// The web app syncs with other devices through a real Olymp server, as
// theadoc-mobile's interoperability test proved for the phone: records it
// never shows survive, notes written offline survive a reload and reach the
// other device, and a fresh device recovers everything from the web app alone.
//
// Needs a build (npm run build), Chrome (or CHROME_PATH) and the Olymp binary
// (OLYMP_BINARY, default ../olymp.theadoc/target/debug/olymp); skips without it.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('../', import.meta.url));
const olymp = resolve(root, process.env.OLYMP_BINARY ?? '../olymp.theadoc/target/debug/olymp');
const credentials = { name: 'web.e2e', password: 'a guest learns café 🙂' };

const eventually = async (check, what) => {
  for (let i = 0; i < 150; i++) {
    const value = await check();
    if (value) return value;
    await new Promise(done => setTimeout(done, 100));
  }
  assert.fail('Timed out waiting for ' + what);
};

// A replica with an in-memory store, standing in for another device.
function peer(sdk, session) {
  let state, tail = Promise.resolve();
  const chunks = new Map();
  return new sdk.Replica(session, {
    scope: JSON.stringify([session.origin, session.account.id]),
    state: async () => structuredClone(state),
    save: async next => { state = structuredClone(next); },
    chunk: async id => chunks.get(id)?.slice(),
    saveChunk: async (id, bytes) => chunks.set(id, bytes.slice()),
    lock: work => { const next = tail.then(work); tail = next.catch(() => {}); return next; },
  });
}

test('web app: signed-out notes, offline notes, records it never shows and fresh-device recovery over Olymp',
  { timeout: 120000, skip: !existsSync(olymp) && `no Olymp binary at ${olymp}` }, async () => {
    const temp = await mkdtemp(join(tmpdir(), 'theadoc-web-interop-'));
    const olympServer = spawn(olymp, [], { stdio: ['ignore', 'pipe', 'inherit'],
      env: { ...process.env, OLYMP_DATA: join(temp, 'olymp'), OLYMP_LISTEN: '127.0.0.1:0', OLYMP_SIGNUP: 'open' } });
    const replicas = [];
    let browser, site;
    try {
      const [line] = await once(createInterface({ input: olympServer.stdout }), 'line');
      process.env.OLYMP_ORIGIN = 'http://' + /listening on (\S+)/u.exec(line)[1];
      // The site proxies /v1 to Olymp, so every device signs in at the site's origin.
      ({ server: site } = await import(`./serve.mjs?interop`));
      site.listen(0, '127.0.0.1');
      await once(site, 'listening');
      const origin = `http://127.0.0.1:${site.address().port}`;
      const sdk = await import(pathToFileURL(join(root, 'dist/olymp/client.js')));
      const wasm = await readFile(join(root, 'dist/olymp/opaque/opaque_bg.wasm'));
      const device = async () => {
        const replica = peer(sdk, await sdk.signIn(origin, { ...credentials, wasm, device: 'test peer' }));
        replicas.push(replica);
        replica.start();
        return replica;
      };

      browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
      const context = await browser.newContext();
      const page = await context.newPage();
      const storage = `${origin}/storage.mjs`;
      await page.goto(`${origin}/notes/`);
      await page.waitForFunction(() => navigator.serviceWorker.controller);
      // Signed out, the app's records live in a local profile; signing in adopts them.
      const localNote = crypto.randomUUID();
      await page.evaluate(async ([url, id]) => (await import(url)).records('saveNote', id, 'Written signed out', true),
        [storage, localNote]);
      await page.evaluate(async ([url, { name, password }]) => {
        const { login } = await import(url);
        await login(name, password, true);
      }, [storage, credentials]);
      await page.waitForLoadState();

      // Another device writes a note with tags, an artifact with a thumbnail,
      // and a record kind the web app has never heard of.
      const other = await device();
      const desktopNote = { kind: 'note', id: '87ec3044-2ae0-445a-9b0f-b903eb515024', text: 'Desktop note',
        title: 'Desktop title', tags: ['desktop-tag'], extra: 'Desktop extra',
        related: [{ kind: 'artifact', id: 'name:curves', relation: 'cited in' }] };
      const artifact = { kind: 'artifact', id: 'name:curves', name: 'Curve Sketchbook', primaryUrl: 'https://example.org/curves',
        thumbnail: { id: 'f0c7a1d2-5b3e-4c8f-9a6d-2e1b0c9d8a7f', mediaType: 'image/png' } };
      const unknown = { kind: 'desktop-academic-appendix', id: 'citation/β', citation: { year: 2026 }, extension: '\ud800 \u0000' };
      const pixels = new Uint8Array(70000).map((_, i) => (i * 7919) % 251);
      await other.put(sdk.recordKey(desktopNote), desktopNote);
      await other.put(sdk.recordKey(artifact), artifact, [pixels]);
      const unknownOp = await other.put(sdk.recordKey(unknown), unknown, [pixels, new TextEncoder().encode('opaque')]);
      await other.sync();
      const unknownHead = (await other.records()).find(head => head.id === unknownOp);

      // The web app shows the desktop note with its thumbnail, and skips it in the queue.
      const shown = await eventually(() => page.evaluate(async url => {
        const { listNotes } = await import(url);
        const entry = (await listNotes()).find(({ note }) => note.title === 'Desktop title');
        return entry && { text: entry.note.text, artifact: entry.artifact?.name, thumbnail: entry.thumbnail?.size };
      }, storage), 'the desktop note on the web');
      assert.deepEqual(shown, { text: 'Desktop note', artifact: 'Curve Sketchbook', thumbnail: pixels.length });
      await page.evaluate(async ([url, id]) => (await import(url)).skipQueue(id), [storage, desktopNote.id]);

      // Offline: a note written in a view survives a reload, then reaches the other device.
      other.close();
      await context.setOffline(true);
      await page.evaluate(async url => (await import(url)).addNote({ text: 'Written offline',
        view: { title: 'World Map', url: 'https://theadoc.de/world-map/' } }), storage);
      await page.reload();
      const offline = await page.evaluate(async url =>
        (await (await import(url)).listNotes()).some(({ note }) => note.text === 'Written offline'), storage);
      assert.ok(offline, 'the offline note survived a reload');
      const listed = await page.evaluate(async url => (await (await import(url)).records('listNotes')).map(note => note.title), storage);
      for (const title of ['Written signed out', 'Desktop title', 'Written offline']) assert.ok(listed.includes(title), title);
      await context.setOffline(false);

      // A fresh device recovers everything from the web app alone.
      const fresh = await device();
      await eventually(async () => (await fresh.records()).some(head => head.value?.text === 'Written offline'),
        'the offline note on a fresh device');
      const heads = await fresh.records();
      assert.equal(heads.find(head => head.key === sdk.recordKey({ kind: 'note', id: localNote }))?.value.text,
        'Written signed out', 'the signed-out note was adopted into the account');
      assert.deepEqual(heads.find(head => head.key === sdk.recordKey(desktopNote)).value,
        { ...desktopNote, tags: ['desktop-tag', 'no-queue'] });
      const preserved = heads.find(head => head.id === unknownOp);
      assert.deepEqual(preserved, unknownHead);
      assert.deepEqual(new Uint8Array(await fresh.attachment(preserved.files[0])), pixels);
    } finally {
      replicas.forEach(replica => replica.close());
      await browser?.close();
      site?.close();
      olympServer.kill();
      await rm(temp, { recursive: true, force: true });
    }
  });
