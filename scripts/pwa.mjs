// The installable app: a web manifest and a service worker that keeps the
// app shell (home, notes, cards, the learner page and the scripts they load)
// usable offline. Records already live in IndexedDB through the Olymp
// replica, which reconnects by itself; the worker only has to serve the pages.
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';

const shellPages = ['./', 'queue/', 'me/', 'learn/', 'app/', 'app/app.js', 'app/app.css'];

async function files(dir, base = '') {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = base + entry.name;
    if (entry.isDirectory()) found.push(...await files(new URL(`${entry.name}/`, dir), `${path}/`));
    else found.push(path);
  }
  return found;
}

/** @param {URL} output */
export async function writePwa(output) {
  await writeFile(new URL('manifest.webmanifest', output), JSON.stringify({
    name: 'theadoc',
    short_name: 'theadoc',
    description: 'Interactive visualizations, practice, notes and flashcards.',
    start_url: './',
    scope: './',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#ffffff',
    icons: [
      { src: 'favicon-192.png', sizes: '192x192', type: 'image/png' },
      { src: 'favicon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  }, null, 2));

  // Top-level scripts and the Olymp SDK; view folders and datasets are cached
  // as they are visited instead.
  const top = (await readdir(output, { withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name !== 'sw.js' && /\.(mjs|js|svg|png)$/u.test(entry.name)).map(entry => entry.name);
  const olymp = (await files(new URL('olymp/', output))).map(path => `olymp/${path}`);
  const shell = [...shellPages, 'site.css', 'manifest.webmanifest', ...top, ...olymp].sort();

  const hash = createHash('sha256');
  for (const path of [...top, ...olymp]) hash.update(path).update(await readFile(new URL(path, output)));
  const version = hash.digest('hex').slice(0, 12);

  const worker = (await readFile(new URL('../src/sw.js', import.meta.url), 'utf8'))
    .replace('__VERSION__', version).replace('__SHELL__', JSON.stringify(shell));
  await writeFile(new URL('sw.js', output), worker);
}
