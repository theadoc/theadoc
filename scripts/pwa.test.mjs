// The built site installs as an app and its shell opens offline.
// Needs a build (npm run build) and Chrome (or CHROME_PATH).
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { server } from './serve.mjs';

let browser, origin;
before(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
});
after(async () => { await browser?.close(); server.close(); });

test('the manifest names the app and its icons', async () => {
  const manifest = JSON.parse(await readFile(new URL('../dist/manifest.webmanifest', import.meta.url), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some(icon => icon.sizes === '512x512'), 'a 512 px icon for the install prompt');
});

test('Chrome finds nothing that stops installing the app', async () => {
  const page = await browser.newPage();
  await page.goto(origin);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const session = await page.context().newCDPSession(page);
  const { installabilityErrors } = await session.send('Page.getInstallabilityErrors');
  // Test browsers run incognito, which only Chrome's own install flow minds.
  assert.deepEqual(installabilityErrors.filter(error => error.errorId !== 'in-incognito'), []);
  await page.close();
});

test('home, notes, queue and cards open offline after one visit', async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(origin);
  // The worker claims the page once it activates; wait for that.
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await context.setOffline(true);
  for (const path of ['', 'notes/', 'queue/', 'cards/']) {
    const response = await page.goto(origin + path);
    assert.ok(response?.ok(), `${path || 'home'} opened offline`);
    assert.ok(await page.locator('header').count(), `${path || 'home'} rendered its header offline`);
  }
  await context.close();
});
