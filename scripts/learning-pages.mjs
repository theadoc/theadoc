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

  // The learner's notes, also those written in the desktop and mobile apps.
  // See src/shared/notes.mjs.
  const notesPath = new URL('notes/', output);
  await mkdir(notesPath);
  await writeFile(new URL('index.html', notesPath), page('Your notes | theadoc', '../', `
    <h1 class="text-3xl font-semibold tracking-tight sm:text-5xl">Your notes</h1>
    <p id="notes-status" class="mt-4" role="status">Loading…</p>
    <noscript><p class="mt-2">Enable JavaScript to see your notes.</p></noscript>
    <ul id="notes-list" class="mt-6 grid gap-3"></ul>`,
  '<script type="module" src="../notes.mjs"></script>', { noindex: true }));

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

  // The learner's flashcards and their practice, shared with the desktop and
  // mobile apps and the J2 trainer. See src/shared/cards.mjs.
  const cardsPath = new URL('cards/', output);
  await mkdir(cardsPath);
  await writeFile(new URL('index.html', cardsPath), page('Your cards | theadoc', '../', `
    <h1 class="text-3xl font-semibold tracking-tight sm:text-5xl">Your cards</h1>
    <p id="cards-status" class="mt-4" role="status">Loading…</p>
    <noscript><p class="mt-2">Enable JavaScript to see your cards.</p></noscript>
    <div id="cards-app" class="mt-6 grid gap-6" hidden>
      <div class="flex flex-wrap items-center gap-2">
        <label class="sr-only" for="cards-deck">Deck</label>
        <select id="cards-deck" class="select select-sm w-auto"><option value="">All cards</option></select>
        <span id="cards-counts" class="text-sm text-base-content/75"></span>
        <button id="cards-practise" class="btn btn-primary btn-sm" type="button">Practise</button>
        <button id="cards-new" class="btn btn-sm" type="button">New card</button>
      </div>
      <section id="cards-practice" class="grid gap-4 rounded-box border border-base-300 bg-base-100 p-6" hidden aria-live="polite">
        <div id="cards-front" class="whitespace-pre-wrap wrap-anywhere text-xl"></div>
        <div id="cards-back" class="whitespace-pre-wrap wrap-anywhere border-t border-base-300 pt-4" hidden></div>
        <div class="flex flex-wrap gap-2">
          <button id="cards-show" class="btn btn-primary" type="button">Show answer <kbd class="kbd kbd-sm">Space</kbd></button>
          <span id="cards-grades" class="flex flex-wrap gap-2" hidden>
            <button class="btn" type="button" data-score="-2">Again <kbd class="kbd kbd-sm">1</kbd></button>
            <button class="btn" type="button" data-score="-1">Hard <kbd class="kbd kbd-sm">2</kbd></button>
            <button class="btn" type="button" data-score="1">Good <kbd class="kbd kbd-sm">3</kbd></button>
            <button class="btn" type="button" data-score="2">Easy <kbd class="kbd kbd-sm">4</kbd></button>
          </span>
          <button id="cards-stop" class="btn btn-ghost ms-auto" type="button">Stop</button>
        </div>
      </section>
      <form id="cards-form" class="grid gap-3 rounded-box border border-base-300 bg-base-100 p-4" hidden>
        <label class="grid gap-1"><span class="text-sm font-medium">Front</span>
          <textarea name="front" class="textarea w-full" rows="3" required></textarea></label>
        <label class="grid gap-1"><span class="text-sm font-medium">Back</span>
          <textarea name="back" class="textarea w-full" rows="3" required></textarea></label>
        <label class="grid gap-1"><span class="text-sm font-medium">Tags <span class="font-normal text-base-content/75">(comma-separated; a deck is a tag)</span></span>
          <input name="tags" class="input w-full" autocomplete="off"></label>
        <label class="flex items-center gap-2"><input name="suspended" type="checkbox" class="checkbox checkbox-sm"> Suspended (left out of practice)</label>
        <div class="flex gap-2"><button class="btn btn-primary btn-sm" type="submit">Save</button>
          <button id="cards-cancel" class="btn btn-ghost btn-sm" type="button">Cancel</button></div>
      </form>
      <ul id="cards-list" class="grid gap-3"></ul>
    </div>`,
  '<script type="module" src="../cards.mjs"></script>', { noindex: true }));
}
