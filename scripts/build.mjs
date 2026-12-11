import { fileURLToPath } from 'node:url';
import { build as esbuild } from 'esbuild';
import { activityFrame } from './activity-frame.mjs';
import { bundleActivity, libraryStyles } from './activity-libraries.mjs';
import { datasetStore } from './datasets.mjs';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { entries } from '../src/catalog.mjs';
import { validateInteractionMarkup } from '../src/view-interactions.mjs';
import { readActivityScript } from './activity-script.mjs';
import { escapeHTML, writeLearningPages } from './learning-pages.mjs';
import { buildGraph } from './signals-graph.mjs';
import { loadHomeRows } from './home-rows.mjs';
import { cardHTML } from '../src/shared/card.mjs';
import { tagSlug, tagTitle } from '../src/shared/tags.mjs';
import { relatedTags, relatedViews, tagIndex } from './tags.mjs';
import { writePwa } from './pwa.mjs';
import { outputFor, target } from '../src/targets.mjs';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const output = new URL(outputFor(target), root);
const lucide = import.meta.resolve('lucide-static/package.json');

const brand = (file) => readFileSync(new URL(`vendor/theadoc-brand/${file}`, root), 'utf8').trim();
const brandFiles = ['favicon.svg', 'favicon-180.png', 'favicon-192.png', 'favicon-512.png'];
// The site's public address. Production builds set it; link cards, canonical
// URLs and the sitemap need absolute URLs, so local builds leave them out.
const publicOrigin = process.env.VIZINT_PUBLIC_ORIGIN;
const siteDescription = 'Interactive visualizations and practice across a wide range of fields.';
const siteCard = { file: 'og.png', source: 'src/og.png' };

// A link card image, with a content hash so chat apps and social sites,
// which cache cards by URL, pick up a new capture.
function cardImage(path, source) {
  const hash = createHash('sha256').update(readFileSync(new URL(source, root))).digest('hex').slice(0, 10);
  return `${path}?v=${hash}`;
}

// Link card, canonical URL and structured data for a public page.
function pageMeta(title, { description = '', path, image, imageSize = [1200, 630], imageAlt = '', noindex = false, jsonLD } = {}) {
  const tag = (attribute, name, content) => `\n  <meta ${attribute}="${name}" content="${escapeHTML(String(content))}">`;
  let meta = description ? tag('name', 'description', description) : '';
  if (noindex) meta += tag('name', 'robots', 'noindex');
  if (!publicOrigin || path === undefined) return meta;
  const url = new URL(path, publicOrigin).href;
  meta += `\n  <link rel="canonical" href="${escapeHTML(url)}">`;
  meta += tag('property', 'og:type', 'website') + tag('property', 'og:site_name', 'theadoc')
    + tag('property', 'og:title', title) + tag('property', 'og:url', url);
  if (description) meta += tag('property', 'og:description', description);
  if (image) {
    meta += tag('property', 'og:image', new URL(image, publicOrigin).href)
      + tag('property', 'og:image:width', imageSize[0]) + tag('property', 'og:image:height', imageSize[1]);
    if (imageAlt) meta += tag('property', 'og:image:alt', imageAlt);
  }
  meta += tag('name', 'twitter:card', image ? 'summary_large_image' : 'summary');
  if (jsonLD) {
    const json = JSON.stringify({ '@context': 'https://schema.org', ...jsonLD(url) }).replace(/</g, '\\u003c');
    meta += `\n  <script type="application/ld+json">${json}</script>`;
  }
  return meta;
}

// Made by npm run previews; a first capture runs before it exists.
const hasSiteCard = () => statSync(new URL(siteCard.source, root), { throwIfNoEntry: false })?.isFile() ?? false;
const siteImage = () => hasSiteCard()
  ? { image: cardImage(siteCard.file, siteCard.source), imageAlt: 'theadoc: interactive learning activities' }
  : {};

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

function pageHead(title, prefix, script = '', meta = {}) {
  return `<!doctype html>
<html lang="en" data-theme="corporate">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHTML(title)}</title>
  <link rel="icon" href="${prefix}favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="${prefix}favicon-180.png">${pageMeta(title, meta)}
  <link rel="manifest" href="${prefix}manifest.webmanifest">
  <meta name="theme-color" content="#ffffff">
  <link rel="stylesheet" href="${prefix}site.css">
  <script type="module" src="${prefix}account.mjs"></script>
  <script type="module" src="${prefix}pwa.mjs"></script>
  ${script}
</head>`;
}

// The header search: suggestions while typing (src/shared/header-search.mjs);
// submitting opens the search page, which also works without JavaScript.
function headerSearch(prefix) {
  return `<form id="site-search" class="site-search" role="search" action="${prefix}learn/" method="get"
        data-index="${prefix}learn/search-index.json" data-root="${prefix || './'}">
        <div class="join w-full">
          <input class="input join-item min-w-0 flex-1" type="search" name="q" placeholder="Search activities"
            aria-label="Search learning material" role="combobox" aria-autocomplete="list" aria-expanded="false"
            aria-controls="site-search-list" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">
          <button class="btn btn-primary join-item" type="submit" aria-label="Search">${icon('search')}</button>
        </div>
        <div class="site-search-popup" hidden>
          <div id="site-search-list" role="listbox" aria-label="Suggestions"></div>
          <p class="site-search-note" hidden></p>
        </div>
        <p class="sr-only" role="status"></p>
      </form>`;
}

function page(title, prefix, body, script = '', meta = {}, width = 'max-w-4xl', { search = true } = {}) {
  return `${pageHead(title, prefix, script, meta)}
<body class="min-h-screen bg-base-200/55 text-base-content antialiased">
  <header class="border-b border-base-300 bg-base-100">
    <nav class="navbar relative mx-auto min-h-16 ${width} gap-2 px-3 sm:gap-6 sm:px-8" aria-label="Main">
      <a class="brand-mark shrink-0 rounded-md text-primary" href="${prefix || './'}" aria-label="theadoc home">
        <span class="max-sm:hidden">${brand('theadoc.svg')}</span><span class="brand-tile sm:hidden">${brand('favicon.svg')}</span>
      </a>
      <div class="flex min-w-0 flex-1 justify-center">${search ? headerSearch(prefix) : ''}</div>
      <div class="flex shrink-0 items-center gap-1 sm:gap-2">
        <a class="btn btn-ghost btn-sm btn-square" href="${prefix}notes/" aria-label="Your notes" title="Your notes">${icon('notebook')}</a>
        <a class="btn btn-ghost btn-sm btn-square" href="${prefix}queue/" aria-label="Queue: notes to revisit" title="Queue: notes to revisit">${icon('shuffle')}</a>
        <a class="btn btn-ghost btn-sm btn-square" href="${prefix}cards/" aria-label="Your cards" title="Your cards">${icon('layers')}</a>
        <a class="btn btn-ghost btn-sm btn-square" href="${prefix}me/" aria-label="Your recent learning" title="Your recent learning">${icon('activity')}</a>
        <button id="account-open" class="btn btn-outline btn-sm max-sm:btn-square" type="button" aria-haspopup="dialog" aria-controls="account-dialog" disabled>
          ${icon('user-round')} <span id="account-label" class="max-sm:sr-only">Sign in</span>
        </button>
      </div>
    </nav>
  </header>
  <main class="mx-auto ${width} px-4 py-8 sm:px-8 sm:py-12">${body}</main>
  ${accountDialog()}${search ? `
  <script type="module" src="${prefix}header-search.mjs"></script>` : ''}
</body>
</html>
`;
}

// A view fills the window. Everything about it lives in a drawer behind one
// floating menu button; the credit also shows once as a dismissable note.
function viewPage({ slug, title, description, source, tags, preview, og }) {
  const section = (heading, body) => `<section class="grid gap-2">
          <h3 class="text-sm font-semibold">${heading}</h3>
          ${body}
        </section>`;
  const card = og ? { image: cardImage(`${slug}/og.png`, `src/views/${slug}/og.png`) }
    : preview ? { image: cardImage(`${slug}/preview.png`, `src/views/${slug}/preview.png`), imageSize: [768, 464] }
    : siteImage();
  const meta = {
    description, path: `${slug}/`, imageAlt: `A screenshot of the ${title} activity`, ...card,
    jsonLD: url => ({
      '@type': 'LearningResource', name: title, description, url,
      ...(publicOrigin && card.image ? { image: new URL(card.image, publicOrigin).href } : {}),
      ...(tags?.length ? { keywords: tags.join(', ') } : {}),
      learningResourceType: 'interactive simulation', interactivityType: 'active',
      isAccessibleForFree: true, inLanguage: 'en',
      isPartOf: { '@type': 'WebSite', name: 'theadoc', url: new URL('/', publicOrigin).href },
    }),
  };
  return `${pageHead(`${title} | theadoc`, '../', '<script type="module" src="../host.mjs"></script>', meta)}
<body class="h-dvh overflow-hidden bg-base-100 text-base-content antialiased">
  <h1 class="sr-only">${escapeHTML(title)}</h1>
  <template id="activity-template"><iframe title="${escapeHTML(title)}" allow="clipboard-write; web-share" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"></iframe></template>
  <main id="activity" data-entry="${slug}" data-title="${escapeHTML(title)}"${preview ? ' data-preview="preview.png"' : ''}>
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
          <li><button id="note-open" class="min-h-11" type="button" aria-haspopup="dialog" aria-controls="note-dialog">
            ${icon('notebook-pen')} Add a note
          </button></li>
          <li><a class="min-h-11" href="../notes/">${icon('notebook')} Your notes</a></li>
          <li><a class="min-h-11" href="../queue/">${icon('shuffle')} Queue</a></li>
          <li><a class="min-h-11" href="../cards/">${icon('layers')} Your cards</a></li>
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
    <div id="note-toast" class="view-toast" hidden>
      <p class="text-sm" role="status">Note saved. <a class="link" href="../notes/">Your notes</a></p>
    </div>
    <div id="save-toast" class="view-toast view-toast-error" hidden>
      <p id="save-status" class="text-sm" role="status"></p>
      <button class="btn btn-ghost btn-sm" type="button" id="retry" hidden>${icon('rotate-ccw')} Retry</button>
    </div>
  </div>
  <dialog id="note-dialog" class="modal" aria-labelledby="note-title">
    <div class="modal-box max-w-md rounded-xl">
      <h2 id="note-title" class="text-xl font-semibold">Add a note</h2>
      <p class="mt-1 text-sm text-base-content/75">It links back to this activity. Find it later under Your notes.</p>
      <form id="note-form" method="dialog" class="mt-4 grid gap-3">
        <textarea class="textarea w-full" name="text" rows="5" maxlength="20000" required aria-label="Note"
          placeholder="Something to look up later?"></textarea>
        <div class="flex justify-end gap-2">
          <button class="btn btn-ghost" value="cancel" formnovalidate>Cancel</button>
          <button class="btn btn-primary" value="save">Save note</button>
        </div>
      </form>
    </div>
  </dialog>
  ${accountDialog()}
</body>
</html>
`;
}

await rm(output, { recursive: true, force: true });
await mkdir(output);
await import('./olymp.mjs');
await cp(new URL('src/shared/', root), output, { recursive: true });
// The host: the web host's modules, then the target's own over them. Pages
// import them by name (storage.mjs, capabilities.mjs); see src/hosts/README.md.
await cp(new URL('src/hosts/web/', root), output, { recursive: true });
if (target !== 'web') await cp(new URL(`src/hosts/${target}/`, root), output, { recursive: true });
// Card scheduling for the cards page (src/shared/cards.mjs), with ts-fsrs inlined.
await esbuild({
  entryPoints: [fileURLToPath(new URL('src/lib/srs/cards.mjs', root))],
  outfile: fileURLToPath(new URL('srs-cards.mjs', output)),
  bundle: true, format: 'esm', minify: true, legalComments: 'none', logLevel: 'warning',
});
// The app's record calls (src/app/records), for the host's storage.mjs.
await esbuild({
  entryPoints: [fileURLToPath(new URL('src/app/records/replica.mjs', root))],
  outfile: fileURLToPath(new URL('records-calls.mjs', output)),
  bundle: true, format: 'esm', minify: true, legalComments: 'none', logLevel: 'warning',
});
await cp(new URL('LICENSE', lucide), new URL('lucide-license.txt', output));
for (const file of brandFiles) await cp(new URL(`vendor/theadoc-brand/${file}`, root), new URL(file, output));
if (hasSiteCard()) await cp(new URL(siteCard.source, root), new URL(siteCard.file, output));
await writeLearningPages({ output, page, entries, siteImage });
// The signal graph, for the learner page's namespace descriptions.
await writeFile(new URL('signals.json', output), JSON.stringify((await buildGraph()).graph));

// Every pack is published once under its hash. Small ones also travel inside
// the views that use them, up to a per-view budget.
const inlineBudget = Number(process.env.VIZINT_INLINE_BUDGET ?? 1024 * 1024);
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
    const { title, kind, source, sourceUrl, license, licenseUrl, notice, meta, drawing } = datasetStore.get(id);
    const { hash, name } = packs.get(id);
    return {
      id, title, kind, hash, source, sourceUrl, license, licenseUrl, notice,
      // For the choice card: see src/runtime/choice-drawings.js.
      name: meta?.name, language: meta?.language, drawing,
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
    `<li><a class="badge badge-outline h-8 hover:border-base-content" href="../tags/${tagSlug(tag)}/">${escapeHTML(tag)}</a></li>`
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
  if (entry.og) await cp(new URL(`src/views/${slug}/og.png`, root), new URL('og.png', path));
  await writeFile(new URL('index.html', path), viewPage(entry));
}

// The front page: rows of cards that scroll sideways. See src/home.yml.
const homeRows = loadHomeRows(entries, root);
function homeRow({ kind, title, views, more, limit, tag, size, hidden }, index) {
  const id = `row-${index}`;
  const cards = views.map(({ slug, title, description, preview }) =>
    cardHTML({ path: `${slug}/`, title, description, preview: preview ? `${slug}/preview.png` : undefined }));
  const data = kind === 'recent' ? ` data-row="recent" data-limit="${limit}" hidden`
    : kind === 'tag' ? ` data-row="tag" data-tag="${escapeHTML(tag)}" data-size="${size}"${hidden ? ' hidden' : ''}` : '';
  const heading = more ? `<a class="link link-hover" href="./${escapeHTML(more)}">${escapeHTML(title)}</a>` : escapeHTML(title);
  return `
  <section class="home-section" aria-labelledby="${id}"${data}>
    <div class="flex items-baseline justify-between gap-4">
      <h2 id="${id}" class="text-xl font-semibold">${heading}</h2>
      ${more ? `<a class="link link-primary shrink-0 text-sm" href="./${escapeHTML(more)}">See all</a>` : ''}
    </div>
    <div class="home-scroller mt-3"><ul class="home-row">${cards.join('')}</ul></div>
  </section>`;
}

// A page per tag: its views, then views that are probably related though they
// do not carry it, and the tags that go with it. See scripts/tags.mjs.
const tags = tagIndex(entries);
const gridCards = views => `<ul class="tag-grid mt-4">${views.map(({ slug, title, description, preview }) =>
  cardHTML({ path: `../../${slug}/`, title, description, preview: preview ? `../../${slug}/preview.png` : undefined })).join('')}</ul>`;
await mkdir(new URL('tags/', output), { recursive: true });
for (const tag of tags.values()) {
  const related = relatedViews(tags, entries, tag.key);
  const others = relatedTags(tags, tag.key);
  const count = `${tag.views.length} ${tag.views.length === 1 ? 'activity' : 'activities'}`;
  const description = `Interactive visualizations and practice on ${tag.name}: ${tag.views.map(view => view.title).join(', ')}.`;
  const folder = new URL(`tags/${tag.slug}/`, output);
  await mkdir(folder);
  await writeFile(new URL('index.html', folder), page(`${tagTitle(tag.name)} | theadoc`, '../../', `
    <p class="text-sm"><a class="link link-hover" href="../../">All activities</a></p>
    <h1 class="mt-2 text-3xl font-semibold tracking-tight sm:text-5xl">${escapeHTML(tagTitle(tag.name))}</h1>
    <p class="mt-2 text-base-content/75">${count}</p>
    ${gridCards(tag.views)}
    ${related.length ? `<section class="mt-12" aria-labelledby="related-views">
      <h2 id="related-views" class="text-xl font-semibold">Probably related</h2>
      <p class="text-sm text-base-content/75">Activities not tagged ${escapeHTML(tag.name)}, whose other tags are much like these.</p>
      ${gridCards(related)}
    </section>` : ''}
    ${others.length ? `<section class="mt-12" aria-labelledby="related-tags">
      <h2 id="related-tags" class="text-xl font-semibold">Goes with</h2>
      <ul class="mt-3 flex flex-wrap gap-2">${others.map(({ tag: other, shared }) =>
        `<li><a class="badge badge-outline h-8 hover:border-base-content" href="../${other.slug}/">${escapeHTML(other.name)} <span class="text-base-content/60">${shared}</span></a></li>`).join('')}</ul>
    </section>` : ''}`, '', { description, path: `tags/${tag.slug}/`, ...siteImage() }, 'max-w-7xl'));
}

await writeFile(new URL('index.html', output), page('theadoc', '', `
  <h1 class="sr-only">theadoc: interactive visualizations and practice</h1>
  <div class="grid gap-10">${homeRows.map(homeRow).join('')}</div>`,
  '<script type="module" src="./home.mjs"></script>', {
  description: siteDescription, path: '', ...siteImage(),
  jsonLD: url => ({
    '@type': 'WebSite', name: 'theadoc', url, description: siteDescription,
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${new URL('learn/', url).href}?q={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  }),
}, 'max-w-7xl'));

// Crawlers: everything may be crawled; frames and the learner's own page
// carry noindex themselves. The sitemap needs absolute URLs.
const sitemapPaths = ['', 'learn/', ...entries.map(({ slug }) => `${slug}/`), ...[...tags.values()].map(({ slug }) => `tags/${slug}/`)];
await writeFile(new URL('robots.txt', output), `User-agent: *\nAllow: /\n${publicOrigin ? `\nSitemap: ${new URL('sitemap.xml', publicOrigin).href}\n` : ''}`);
if (publicOrigin) {
  await writeFile(new URL('sitemap.xml', output), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapPaths.map(path => `  <url><loc>${escapeHTML(new URL(path, publicOrigin).href)}</loc></url>`).join('\n')}
</urlset>
`);
}

await writePwa(output);

console.log(`Built ${target}: ${entries.length} views and ${tags.size} tag pages.`);
