import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { readdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { entries } from '../src/catalog.mjs';
import { server } from './serve.mjs';


const selected = new Set(process.argv.slice(2).filter(arg => !arg.startsWith('-')));
for (const slug of selected) {
  if (!entries.some(entry => entry.slug === slug)) throw new Error(`Unknown view ${slug}`);
}
const refresh = process.argv.includes('--all') || selected.size > 0;
const width = 768;
const height = 464;
const build = () => execFileSync(process.execPath, [process.env.npm_execpath, 'run', 'build'], {
  cwd: new URL('../', import.meta.url),
  stdio: 'inherit',
});

async function capturePreview(page, origin, { slug, previewReady, previewHash = '' }, folder) {
  const response = await page.goto(new URL(`${slug}/view.html${previewHash}`, origin).href);
  if (!response?.ok()) throw new Error(`Could not load ${slug}.`);
  await page.locator(previewReady ?? 'body').first().waitFor();
  const screenshot = await page.screenshot({ animations: 'disabled' });
  try {
    await writeFile(new URL('preview.png', folder), screenshot, { flag: refresh ? 'w' : 'wx' });
    console.log(`Saved src/views/${slug}/preview.png`);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
}

const pending = [];
for (const entry of entries) {
  if (selected.size && !selected.has(entry.slug)) continue;
  const folder = new URL(`../src/views/${entry.slug}/`, import.meta.url);
  if (refresh || !(await readdir(folder)).includes('preview.png')) pending.push({ entry, folder });
}
if (!pending.length) {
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
    const page = await browser.newPage({
      viewport: { width, height },
      reducedMotion: 'reduce',
    });
    for (const { entry, folder } of pending) {
      await capturePreview(page, origin, entry, folder);
    }
  } finally {
    server.close();
    await browser.close();
  }
  build();
}
