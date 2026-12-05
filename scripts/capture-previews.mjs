import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { entries } from '../src/catalog.mjs';
import { server } from './serve.mjs';


const selected = new Set(process.argv.slice(2).filter(arg => !arg.startsWith('-')));
for (const slug of selected) {
  if (!entries.some(entry => entry.slug === slug)) throw new Error(`Unknown view ${slug}`);
}
const refresh = process.argv.includes('--all') || selected.size > 0;
// The card image on the home page and in search, and the link card for
// social media and chat apps (Open Graph's 1.91:1).
const shots = [
  { file: 'preview.png', viewport: { width: 768, height: 464 } },
  { file: 'og.png', viewport: { width: 1200, height: 630 } },
];
const siteCard = new URL('../src/og.png', import.meta.url);
const build = () => execFileSync(process.execPath, [process.env.npm_execpath, 'run', 'build'], {
  cwd: new URL('../', import.meta.url),
  stdio: 'inherit',
});

async function save(file, screenshot, label) {
  try {
    await writeFile(file, screenshot, { flag: refresh ? 'w' : 'wx' });
    console.log(`Saved ${label}`);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
}

async function capturePreview(page, origin, { slug, previewReady, previewHash = '' }, folder, file) {
  const response = await page.goto(new URL(`${slug}/view.html${previewHash}`, origin).href);
  if (!response?.ok()) throw new Error(`Could not load ${slug}.`);
  await page.locator(previewReady ?? 'body').first().waitFor();
  await save(new URL(file, folder), await page.screenshot({ animations: 'disabled' }), `src/views/${slug}/${file}`);
}

const pending = [];
for (const entry of entries) {
  if (selected.size && !selected.has(entry.slug)) continue;
  const folder = new URL(`../src/views/${entry.slug}/`, import.meta.url);
  const files = await readdir(folder);
  if (refresh || shots.some(({ file }) => !files.includes(file))) pending.push({ entry, folder });
}
if (!pending.length && existsSync(siteCard)) {
  console.log('All views already have previews.');
} else {
  build();
  // Software WebGL, so 3D views render the same on machines without a GPU.
  const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH, args }
    : { channel: 'chrome', args });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${server.address().port}/`;
    for (const { file, viewport } of shots) {
      const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
      for (const { entry, folder } of pending) {
        await capturePreview(page, origin, entry, folder, file);
      }
      await page.close();
    }
    // The site's own link card: the top of the home page, with its first view cards.
    if (pending.length) build();
    const page = await browser.newPage({ viewport: shots[1].viewport, reducedMotion: 'reduce' });
    const response = await page.goto(origin);
    if (!response?.ok()) throw new Error('Could not load the home page.');
    await page.screenshot({ animations: 'disabled', path: siteCard.pathname });
    console.log('Saved src/og.png');
  } finally {
    server.close();
    await browser.close();
  }
  build();
}
