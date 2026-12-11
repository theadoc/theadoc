// The app (/app/, src/app) runs on the web host: every page opens without
// errors at desktop and phone widths, and a note written in its editor is
// kept across a reload. Needs a build (npm run build) and Chrome (or CHROME_PATH).
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { server } from './serve.mjs';

const routes = ['notes', 'lists', 'cards', 'goal', 'zettelkasten', 'sources', 'inbox', 'account'];
let browser, origin;
before(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
});
after(async () => { await browser?.close(); server.close(); });

for (const [width, name] of [[1200, 'desktop'], [390, 'phone']]) {
  test(`app: every page opens without errors at ${name} width`, async () => {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    for (const route of routes) {
      await page.goto(`${origin}app/#/${route}`);
      await page.locator('nav[aria-label="Workspace"]').waitFor();
      await page.waitForLoadState('networkidle');
      assert.equal(await page.locator('[role=alert]').count(), 0, `${route} shows no error`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${route} fits the width`);
    }
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('app: a note written signed out is kept across a reload', async () => {
  const page = await browser.newPage();
  await page.goto(`${origin}app/#/notes`);
  await page.getByRole('link', { name: 'New note' }).click();
  await page.getByLabel('Title').fill('Written in the app');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('status').filter({ hasText: 'Saved' }).waitFor();
  await page.reload();
  await page.getByRole('complementary', { name: 'Notes' }).getByText('Written in the app').waitFor();
  await page.close();
});

test('app: notes and cards a guest kept before the local profile move into it once', async () => {
  const page = await browser.newPage();
  await page.goto(`${origin}queue/`);
  // The first load moves whatever guest records there are (none); let it finish.
  await page.waitForFunction(() => localStorage.getItem('theadoc-guest-records-moved'));
  await page.evaluate(async () => {
    const id = crypto.randomUUID();
    await (await import('/notes-guest.mjs')).addNote({ kind: 'note', id, text: 'Kept as a guest' },
      { kind: 'artifact', id: 'name:6775657374', name: 'guest' }, undefined, Date.now());
    await (await import('/cards-guest.mjs')).saveCard({ kind: 'card', id: crypto.randomUUID(), front: 'guest front', back: 'b' });
    localStorage.removeItem('theadoc-guest-records-moved');
  });
  // Wait until both guest stores have committed.
  await page.waitForFunction(async () => (await (await import('/cards-guest.mjs')).listCards()).length
    && (await (await import('/notes-guest.mjs')).listNotes()).some(entry => entry.artifact));
  await page.reload();
  const moved = await page.evaluate(async () => {
    const storage = await import('/storage.mjs');
    return { notes: (await storage.records('listNotes')).map(note => note.title),
      cards: (await storage.listCards()).map(card => card.front) };
  });
  assert.ok(moved.notes.includes('Kept as a guest'), JSON.stringify(moved));
  assert.ok(moved.cards.includes('guest front'), JSON.stringify(moved));
  await page.close();
});
