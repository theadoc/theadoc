import { activityFrame } from './activity-frame.mjs';
import { bundleActivity, libraryStyles } from './activity-libraries.mjs';
import { datasetStore } from './datasets.mjs';
import { readFileSync } from 'node:fs';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { entries } from '../src/catalog.mjs';
import { validateInteractionMarkup } from '../src/view-interactions.mjs';
import { readActivityScript } from './activity-script.mjs';
import { escapeHTML, writeLearningPages } from './learning-pages.mjs';
import { buildGraph } from './signals-graph.mjs';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const output = new URL('dist/', root);
const lucide = import.meta.resolve('lucide-static/package.json');

const brand = (file) => readFileSync(new URL(`vendor/theadoc-brand/${file}`, root), 'utf8').trim();
const brandFiles = ['favicon.svg', 'favicon-180.png'];

function icon(name) {
  const svg = readFileSync(new URL(`icons/${name}.svg`, lucide), 'utf8');
  return svg.replace('<svg', '<svg aria-hidden="true" focusable="false"').trimEnd();
}

function accountDialog() {
  return `<dialog id="account-dialog" class="modal" aria-labelledby="account-title">
    <div class="modal-box max-w-sm rounded-xl">
      <form method="dialog">
        <button class="btn btn-ghost btn-sm btn-square absolute top-3 right-3" aria-label="Close account dialog">
          ${icon('x')}
        </button>
      </form>
      <h2 id="account-title" class="pr-9 text-xl font-semibold">Sign in</h2>
      <form id="olymp-account" method="post" class="mt-4">
        <fieldset id="account-controls" class="min-w-0">
          <div id="account-guest" class="space-y-4">
            <div class="grid gap-3">
              <label class="grid gap-1.5 text-sm font-medium">
                Login name
                <input class="input w-full" name="name" required autocomplete="username" autofocus>
              </label>
              <label class="grid gap-1.5 text-sm font-medium">
                Password
                <input class="input w-full" name="password" type="password" required autocomplete="current-password">
              </label>
            </div>
            <button id="account-submit" class="btn btn-primary w-full" type="submit">Sign in</button>
            <button id="account-mode" class="btn btn-link btn-sm w-full" type="button">Create an account</button>
            <p class="text-sm text-base-content/75">Signed-out practice stays on this device.</p>
          </div>
          <div id="account-member" hidden>
            <p id="account-name" class="wrap-anywhere font-medium"></p>
            <p id="olymp-status" class="mt-1 text-sm text-base-content/75" role="status"></p>
            <h3 class="mt-4 text-sm font-semibold">Devices</h3>
            <ul id="account-devices" class="mt-2 grid gap-2 text-sm"></ul>
            <p class="mt-3 text-xs text-base-content/75">Your devices sync with each other while they are online at the same time. Olymp keeps no copy of your data.</p>
            <div class="mt-4 flex flex-wrap gap-2">
              <button class="btn btn-outline" type="submit">${icon('log-out')} Sign out</button>
              <button id="account-delete" class="btn btn-ghost text-error" type="button">Delete account</button>
            </div>
          </div>
        </fieldset>
      </form>
      <p id="olymp-error" class="rounded-field text-sm text-base-content not-empty:mt-4 not-empty:bg-error/10 not-empty:p-3" role="alert"></p>
    </div>
    <form method="dialog" class="modal-backdrop">
      <button type="submit" tabindex="-1" aria-hidden="true">Close</button>
    </form>
  </dialog>`;
}

function pageHead(title, prefix, script = '', description = '') {
  return `<!doctype html>
<html lang="en" data-theme="corporate">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHTML(title)}</title>
  <link rel="icon" href="${prefix}favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="${prefix}favicon-180.png">${description ? `
  <meta name="description" content="${escapeHTML(description)}">` : ''}
  <link rel="stylesheet" href="${prefix}site.css">
  <script type="module" src="${prefix}account.mjs"></script>
  ${script}
</head>`;
}

function page(title, prefix, body, script = '') {
  return `${pageHead(title, prefix, script)}
<body class="min-h-screen bg-base-200/55 text-base-content antialiased">
  <header class="border-b border-base-300 bg-base-100">
    <nav class="navbar mx-auto min-h-16 max-w-4xl justify-between px-4 sm:px-8" aria-label="Main">
      <a class="brand-mark rounded-md text-primary" href="${prefix || './'}">${brand('theadoc.svg')}</a>
      <button id="account-open" class="btn btn-outline btn-sm" type="button" aria-haspopup="dialog" aria-controls="account-dialog" disabled>
        ${icon('user-round')} <span id="account-label">Sign in</span>
      </button>
    </nav>
  </header>
  <main class="mx-auto max-w-4xl px-4 py-8 sm:px-8 sm:py-12">${body}</main>
  ${accountDialog()}
</body>
</html>
`;
}

// A view fills the window. Everything about it lives in a drawer behind one
// floating menu button; the credit also shows once as a dismissable note.
function viewPage({ slug, title, description, source, tags }) {
  const section = (heading, body) => `<section class="grid gap-2">
          <h3 class="text-sm font-semibold">${heading}</h3>
          ${body}
        </section>`;
  return `${pageHead(`${title} | theadoc`, '../', '<script type="module" src="../host.mjs"></script>', description)}
<body class="h-dvh overflow-hidden bg-base-100 text-base-content antialiased">
  <h1 class="sr-only">${escapeHTML(title)}</h1>
  <template id="activity-template"><iframe title="${escapeHTML(title)}" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"></iframe></template>
  <main id="activity" data-entry="${slug}">
    <div class="view-loading" aria-hidden="true">${brand('theadoc-stacked.svg')}</div>
    <noscript><p class="alert alert-info m-4">Enable JavaScript to use this activity.</p></noscript>
  </main>
  <button id="menu-open" class="view-fab btn btn-circle" type="button" aria-label="Menu" title="Menu"
    aria-haspopup="dialog" aria-controls="view-menu">${icon('menu')}</button>
  <dialog id="view-menu" class="view-drawer" aria-labelledby="view-menu-title">
    <div class="flex min-h-full flex-col gap-6 p-5">
      <div class="flex items-center justify-between gap-2">
        <a class="link link-hover inline-flex items-center gap-1.5 text-sm" href="../">${icon('arrow-left')} All activities</a>
        <form method="dialog">
          <button class="btn btn-ghost btn-square btn-sm" aria-label="Close menu" autofocus>${icon('x')}</button>
        </form>
      </div>
      <div class="grid gap-2">
        <h2 id="view-menu-title" class="text-2xl leading-tight font-semibold tracking-tight">${escapeHTML(title)}</h2>
        <p class="text-sm leading-relaxed text-base-content/75">${escapeHTML(description)}</p>
      </div>
      ${tags?.length ? section('Tags', tagLinks(tags)) : ''}
      ${source ? section('Credits', `<p class="text-sm leading-relaxed text-base-content/75">${escapeHTML(source)}</p>`) : ''}
      <div class="mt-auto grid gap-3 border-t border-base-300 pt-4">
        <ul class="menu -mx-3 w-auto p-0">
          <li><a class="min-h-11" href="../learn/">${icon('search')} Find learning material</a></li>
          <li><a class="min-h-11" href="../me/">${icon('activity')} Your recent learning</a></li>
          <li><button id="account-open" class="min-h-11" type="button" aria-haspopup="dialog" aria-controls="account-dialog" disabled>
            ${icon('user-round')} <span id="account-label">Sign in</span>
          </button></li>
          <li id="fullscreen-item" hidden><button id="fullscreen-toggle" class="min-h-11" type="button">
            <span class="fullscreen-enter">${icon('maximize')} Browser fullscreen</span>
            <span class="fullscreen-exit">${icon('minimize')} Exit fullscreen</span>
          </button></li>
        </ul>
        <p id="save-line" class="text-sm text-base-content/75">Progress is kept on this device.</p>
      </div>
    </div>
  </dialog>
  <div class="view-notices" aria-live="polite">
    ${source ? `<div id="credit-note" class="view-toast" hidden>
      <p class="text-sm">${escapeHTML(source)}</p>
      <button class="btn btn-ghost btn-square btn-sm" type="button" id="credit-dismiss" aria-label="Dismiss credit">${icon('x')}</button>
    </div>` : ''}
    <div id="save-toast" class="view-toast view-toast-error" hidden>
      <p id="save-status" class="text-sm" role="status"></p>
      <button class="btn btn-ghost btn-sm" type="button" id="retry" hidden>${icon('rotate-ccw')} Retry</button>
    </div>
  </div>
  ${accountDialog()}
</body>
</html>
`;
}

await rm(output, { recursive: true, force: true });
await mkdir(output);
await import('./olymp.mjs');
await cp(new URL('src/shared/', root), output, { recursive: true });
await cp(new URL('LICENSE', lucide), new URL('lucide-license.txt', output));
for (const file of brandFiles) await cp(new URL(`vendor/theadoc-brand/${file}`, root), new URL(file, output));
await writeLearningPages({ output, page, entries });
// The signal graph, for the learner page's namespace descriptions.
await writeFile(new URL('signals.json', output), JSON.stringify((await buildGraph()).graph));

// Every pack is published once under its hash. Small ones also travel inside
// the views that use them, up to a per-view budget.
const inlineBudget = Number(process.env.VIZINT_INLINE_BUDGET ?? 1024 * 1024);
const publicOrigin = process.env.VIZINT_PUBLIC_ORIGIN;
const packFiles = new Map();
async function publishPack(id) {
  if (!packFiles.has(id)) {
    packFiles.set(id, (async () => {
      const pack = await datasetStore.packDataset(id);
      const name = `${id}.${pack.hash.slice(0, 16)}.vzpk`;
      await mkdir(new URL('datasets/', output), { recursive: true });
      await writeFile(new URL(`datasets/${name}`, output), pack.bytes);
      return { ...pack, name };
    })());
  }
  return packFiles.get(id);
}

async function viewDatasets(entry) {
  const ids = [...new Set(Object.values(entry.datasets).flatMap(slot => slot.options))];
  const packs = new Map(await Promise.all(ids.map(async id => [id, await publishPack(id)])));
  const inline = new Set();
  let remaining = inlineBudget;
  for (const id of [...ids].sort((a, b) => packs.get(a).size - packs.get(b).size)) {
    if (packs.get(id).size > remaining) break;
    inline.add(id);
    remaining -= packs.get(id).size;
  }
  const option = id => {
    const { title, kind, source, sourceUrl, license, licenseUrl, notice, meta } = datasetStore.get(id);
    const { hash, name } = packs.get(id);
    return {
      id, title, kind, hash, source, sourceUrl, license, licenseUrl, notice,
      ...(kind === 'tatoeba-target' ? { learners: meta?.learners } : {}),
      inline: inline.has(id) ? `theadoc-pack-${hash}` : undefined,
      sources: [`../datasets/${name}`, ...(publicOrigin ? [new URL(`datasets/${name}`, publicOrigin).href] : [])],
    };
  };
  return {
    slots: Object.fromEntries(Object.entries(entry.datasets).map(([name, slot]) =>
      [name, { label: slot.label, kind: slot.kind, options: slot.options.map(option) }])),
    packs: [...inline].map(id => ({ id: `theadoc-pack-${packs.get(id).hash}`, base64: packs.get(id).bytes.toString('base64') })),
    remote: ids.some(id => !inline.has(id)),
  };
}

function tagLinks(tags = []) {
  if (!tags.length) return '';
  return `<ul class="flex flex-wrap gap-2" aria-label="Activity tags">${tags.map(tag =>
    `<li><a class="badge badge-outline h-8 hover:border-base-content" href="../learn/?tag=${encodeURIComponent(tag)}">${escapeHTML(tag)}</a></li>`
  ).join('')}</ul>`;
}

for (const entry of entries) {
  const { slug, title, description, source, sizing } = entry;
  const markup = await read(`src/views/${slug}/activity.html`);
  validateInteractionMarkup(entry, markup);
  const { parts, source: script } = await readActivityScript(entry);
  const code = await bundleActivity({ filename: parts.at(-1).file, source: script, libraries: entry.libraries ?? [] });
  const styles = await read(`src/views/${slug}/activity.css`);
  const common = await read('src/frame.css');
  const data = await viewDatasets(entry);
  const context = { slug, tags: entry.tags ?? [], datasets: data.slots };
  const connect = data.remote ? ["'self'", ...(publicOrigin ? [new URL(publicOrigin).origin] : [])] : [];
  const path = new URL(`${slug}/`, output);
  await mkdir(path, { recursive: true });
  await writeFile(new URL('view.html', path), activityFrame({
    title, common, sizing, libraryStyles: await libraryStyles(entry.libraries), styles, markup, code, media: entry.media,
    context, packs: data.packs, connect, images: entry.images === true, modelTextures: entry.modelTextures === true,
  }));
  if (entry.preview) await cp(new URL(`src/views/${slug}/preview.png`, root), new URL('preview.png', path));
  await writeFile(new URL('index.html', path), viewPage({ slug, title, description, source, tags: entry.tags }));
}

const tagCounts = new Map();
for (const entry of entries) {
  for (const tag of new Set((entry.tags ?? []).map(tag => tag.toLowerCase()))) {
    tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
  }
}
const browseTags = [...tagCounts].filter(([, count]) => count >= 2)
  .sort(([a, aCount], [b, bCount]) => bCount - aCount || a.localeCompare(b)).slice(0, 8);
await writeFile(new URL('index.html', output), page('theadoc', '', `
  <h1 class="text-3xl font-semibold tracking-tight sm:text-5xl">Explore and practice</h1>
  <div class="mt-4 flex flex-wrap gap-3">
    <a class="btn btn-outline" href="./learn/">${icon('search')} Find learning material</a>
    <a class="btn btn-outline" href="./me/">${icon('activity')} Your recent learning</a>
  </div>
  <nav class="mt-4 flex flex-wrap gap-3" aria-label="Browse by tag">
    ${browseTags.map(([tag]) => `<a class="link " href="./learn/?tag=${encodeURIComponent(tag)}">${escapeHTML(tag)}</a>`).join('')}
  </nav>
  <div class="mt-6 grid gap-5 sm:mt-8 sm:grid-cols-2">${entries.map(({ slug, title, description, preview }) => `
    <article class="card relative rounded-xl border border-base-300 bg-base-100 transition-colors hover:border-primary focus-within:border-primary">
      ${preview ? `<img class="h-auto w-full rounded-t-xl border-b border-base-300 bg-base-200 object-cover" src="./${slug}/preview.png" width="768" height="464" alt="" decoding="async">` : ''}
      <div class="card-body gap-2 p-5">
        <div class="flex items-start justify-between gap-3">
          <h2 class="card-title leading-snug"><a class="after:absolute after:inset-0 after:rounded-xl" href="./${slug}/">${escapeHTML(title)}</a></h2>
          <span class="shrink-0 text-primary">${icon('arrow-right')}</span>
        </div>
        <p class="text-sm leading-relaxed text-base-content/75">${escapeHTML(description)}</p>
      </div>
    </article>`).join('')}
  </div>`));

console.log(`Built ${entries.length} views.`);
