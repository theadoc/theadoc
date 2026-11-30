// Drives the reading view in a browser: placement, reveal, mark, grade, for each language.
// Usage: node scripts/tatoeba-reading-smoke.mjs   (after npm run build)
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright-core';
import { server } from './serve.mjs';

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}/`;
let failed = false;
try {
  for (const [language, dir] of [['tatoeba-ita', 'ltr'], ['tatoeba-vie', 'ltr'], ['tatoeba-arz', 'rtl']]) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`${origin}tatoeba-reading/view.html#target=${language}`);
    await page.locator('#placement:not([hidden]) button, #sentence:not(:empty)').first().waitFor({ timeout: 30_000 });
    if (await page.locator('#placement').isVisible()) await page.locator('#placement button').nth(1).click();
    const seen = [];
    for (let round = 0; round < 4; round++) {
      await page.locator('#sentence .word').first().waitFor({ timeout: 30_000 });
      const text = await page.locator('#sentence').textContent();
      assert.ok(!seen.includes(text), `repeated sentence ${text}`);
      seen.push(text);
      assert.equal(await page.locator('#sentence').getAttribute('dir'), dir);
      await page.keyboard.press('Space');
      await page.locator('#translations li').first().waitFor();
      await page.locator('#sentence .word').first().click();
      assert.equal(await page.locator('#sentence .word.unknown').count(), 1);
      await page.keyboard.press(String(1 + (round % 3)));
      await page.waitForFunction(previous => document.querySelector('#sentence')?.textContent !== previous, text);
    }
    const progress = await page.locator('#progress').textContent();
    console.log(`${language}: ${seen.length} sentences, ${progress}\n  ${seen.join('\n  ')}`);
    assert.deepEqual(errors, []);
    await page.close();
  }
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  server.close();
  await browser.close();
}
process.exitCode = failed ? 1 : 0;
