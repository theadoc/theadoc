import { mkdir, writeFile } from 'node:fs/promises';

export function escapeHTML(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

const linkTo = (path, label) => `<a class="link link-hover link-primary" href="${path}">${escapeHTML(label)}</a>`;

export async function writeLearningPages({ output, page, entries }) {
  const searchItems = entries.map(({ slug, title, description, tags = [], preview }) => ({
    label: title, description, tags, path: `${slug}/`, preview: preview ? `${slug}/preview.png` : undefined,
  }));
  const searchPath = new URL('learn/', output);
  await mkdir(searchPath);
  await writeFile(new URL('index.html', searchPath), page('Find learning material | Vizint', '../', `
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
    <ul id="search-results" class="mt-3 space-y-2"></ul>`, '<script type="module" src="../search.mjs"></script>'));

  await writeFile(new URL('search-index.json', searchPath), JSON.stringify(searchItems));
}
