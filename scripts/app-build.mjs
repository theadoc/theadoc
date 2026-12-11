// The app (src/app): one React page at /app/, bundled with esbuild. Its
// host's modules (storage.mjs, capabilities.mjs at the site root) stay
// separate files, imported as `theadoc-host/<name>`, so each build target
// runs the same bundle on its own host. Tailwind writes app/app.css after
// (see package.json).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url);

/** @param {URL} output the target's build folder */
export async function writeApp(output) {
  const app = new URL('app/', output);
  await mkdir(app, { recursive: true });
  await build({
    entryPoints: [fileURLToPath(new URL('src/app/main.jsx', root))],
    outfile: fileURLToPath(new URL('app.js', app)),
    bundle: true, format: 'esm', minify: true, jsx: 'automatic', legalComments: 'none', logLevel: 'warning',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [{
      name: 'theadoc-host',
      setup(builder) {
        builder.onResolve({ filter: /^theadoc-host\// }, ({ path }) => ({ path: `../${path.slice('theadoc-host/'.length)}.mjs`, external: true }));
        // Vite's `?raw`: the file's text as a string.
        builder.onResolve({ filter: /\?raw$/ }, ({ path, resolveDir }) => ({
          path: fileURLToPath(new URL(path.slice(0, -'?raw'.length), `file://${resolveDir}/`)), namespace: 'raw',
        }));
        builder.onLoad({ filter: /.*/, namespace: 'raw' }, async ({ path }) => ({ contents: await readFile(path, 'utf8'), loader: 'text' }));
      },
    }],
  });
  const wordmark = (await readFile(new URL('vendor/theadoc-brand/theadoc-stacked.svg', root), 'utf8')).trim();
  await writeFile(new URL('index.html', app), `<!doctype html>
<html lang="en" data-theme="gestalter">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>theadoc</title>
  <link rel="icon" href="../favicon.svg" type="image/svg+xml">
  <link rel="manifest" href="../manifest.webmanifest">
  <link rel="stylesheet" href="app.css">
  <script type="module" src="../pwa.mjs"></script>
  <script type="module" src="app.js"></script>
</head>
<body>
  <div id="root">
    <div class="grid h-dvh place-items-center bg-base-100 text-primary [&_svg]:h-10 [&_svg]:w-auto motion-safe:[&_path]:animate-draw" aria-hidden="true">${wordmark}</div>
  </div>
</body>
</html>
`);
}
