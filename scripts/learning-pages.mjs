import { mkdir, writeFile } from 'node:fs/promises';

export function escapeHTML(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

const linkTo = (path, label) => `<a class="link  link-primary" href="${path}">${escapeHTML(label)}</a>`;

export async function writeLearningPages({ output, page, entries, siteImage }) {
  const searchItems = entries.map(({ slug, title, description, tags = [], preview }) => ({
    label: title, description, tags, path: `${slug}/`, preview: preview ? `${slug}/preview.png` : undefined,
  }));
  const searchPath = new URL('learn/', output);
  await mkdir(searchPath);
  await writeFile(new URL('index.html', searchPath), page('Find learning material | theadoc', '../', `
    <h1 class="text-3xl font-semibold tracking-tight sm:text-5xl">Find learning material</h1>
    <form id="learning-search" role="search" class="mt-6 flex flex-wrap items-end gap-3">
      <label class="grid min-w-0 flex-1 gap-1 font-medium">
        Search
        <input class="input w-full" type="search" name="q" placeholder="Search by title or topic">
      </label>
      <button class="btn btn-primary" type="submit">Search</button>
    </form>
    <p id="search-status" class="mt-4 text-sm" role="status"></p>
    <p id="search-browse" class="mt-2">${linkTo('../', 'Browse all activities')}</p>
    <noscript><p class="mt-2">Enable JavaScript to search.</p></noscript>
    <ul id="search-results" class="mt-3 space-y-2"></ul>`, '<script type="module" src="../search.mjs"></script>', {
    description: 'Search interactive visualizations and practice activities by title or topic.',
    path: 'learn/', ...siteImage(),
  }, undefined, { search: false }));

  await writeFile(new URL('search-index.json', searchPath), JSON.stringify(searchItems));

  // The learner's own signals, across all views. See src/shared/me.mjs.
  const mePath = new URL('me/', output);
  await mkdir(mePath);
  await writeFile(new URL('index.html', mePath), page('Your recent learning | theadoc', '../', `
    <h1 class="text-3xl font-semibold tracking-tight sm:text-5xl">Your recent learning</h1>
    <p id="me-status" class="mt-4" role="status">Loading…</p>
    <noscript><p class="mt-2">Enable JavaScript to see your recent learning.</p></noscript>
    <section id="me-topics" class="mt-8" hidden>
      <h2 class="text-xl font-semibold">Topics</h2>
      <p class="text-sm opacity-70">Larger bubbles: more activity lately. Choose one to find more on it.</p>
      <div id="me-bubbles" class="mt-4"></div>
    </section>
    <div id="me-lists"></div>
    <button id="me-clear" class="btn btn-ghost btn-sm mt-10 text-error" type="button" hidden>Forget which activities you opened</button>`,
  '<script type="module" src="../me.mjs"></script>', { noindex: true }));

  // Notes and cards live in the app now (src/app); their old addresses lead there.
  for (const [path, route, title] of [['notes/', 'notes', 'Your notes'], ['cards/', 'cards', 'Your cards']]) {
    await mkdir(new URL(path, output));
    await writeFile(new URL(`${path}index.html`, output), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex">
<title>${title} | theadoc</title>
<meta http-equiv="refresh" content="0; url=../app/#/${route}">
<script>location.replace('../app/#/${route}' + location.hash.replace(/^#\/?/u, '/'))</script>
</head><body><p><a href="../app/#/${route}">${title}</a></p></body></html>
`);
  }

  // A few notes to revisit, sized for a phone. See src/shared/queue.mjs.
  const queuePath = new URL('queue/', output);
  await mkdir(queuePath);
  await writeFile(new URL('index.html', queuePath), page('Queue | theadoc', '../', `
    <h1 class="text-3xl font-semibold tracking-tight sm:text-5xl">Queue</h1>
    <p id="queue-status" class="mt-4" role="status">Loading…</p>
    <noscript><p class="mt-2">Enable JavaScript to see your queue.</p></noscript>
    <ul id="queue-list" class="mt-6 grid gap-3"></ul>
    <button id="queue-next" class="btn btn-primary mt-6 w-full sm:w-auto" type="button" hidden>Next</button>`,
  '<script type="module" src="../queue.mjs"></script>', { noindex: true }, 'max-w-xl'));

}
