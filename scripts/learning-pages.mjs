import { mkdir, writeFile } from 'node:fs/promises';

export function escapeHTML(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

const kindLabels = { view: 'View', topic: 'Topic', skill: 'Skill', fact: 'Fact', question: 'Question' };
const relations = [
  ['topics', 'Topics', 'Covered in'],
  ['teaches', 'What this teaches', 'Taught in'],
  ['answers', 'Questions answered', 'Answered in'],
  ['practices', 'What you practice', 'Practiced in'],
  ['assesses', 'What this checks', 'Assessed in'],
  ['practicesAndAssesses', 'What you practice and answer', 'Practiced and assessed in'],
  ['prerequisites', 'Helpful background', 'Helpful background for'],
];

export function viewPath(entry, exercise) {
  return `${entry.slug}/${exercise ? '#' + exerciseAnchor(exercise) : ''}`;
}

export const exerciseAnchor = exercise => 'exercise-' + exercise.id;
const linkTo = (path, label) => `<a class="link link-hover link-primary" href="${path}">${escapeHTML(label)}</a>`;

export async function writeLearningPages({ output, page, entries }) {
  const searchItems = entries.flatMap(entry => {
    const preview = entry.preview ? `${entry.slug}/preview.png` : undefined;
    const metadata = { description: entry.description, tags: entry.tags ?? [], preview };
    return [
      { ...metadata, kind: 'view', label: entry.title, path: viewPath(entry) },
      ...entry.exercises.map(exercise => ({
        ...metadata, tags: [...metadata.tags, ...(exercise.tags ?? [])], kind: 'exercise', label: exercise.title, path: viewPath(entry, exercise),
      })),
    ];
  });
  const searchPath = new URL('learn/', output);
  await mkdir(searchPath);
  await writeFile(new URL('index.html', searchPath), page('Find learning material | Vizint', '../', `
    <h1 class="text-3xl font-semibold tracking-tight sm:text-5xl">Find learning material</h1>
    <form id="learning-search" role="search" class="mt-6 flex flex-wrap items-end gap-3">
      <label class="grid min-w-0 flex-1 gap-1 font-medium">
        Search
        <input class="input w-full" type="search" name="q" placeholder="Search by title or topic">
      </label>
      <label class="grid gap-1 font-medium">
        Type
        <select class="select w-auto" name="kind">
          <option value="">All types</option>
          ${['view', 'exercise'].map(kind => `<option value="${kind}">${kind === 'view' ? 'Views' : 'Exercises'}</option>`).join('')}
        </select>
      </label>
      <button class="btn btn-primary" type="submit">Search</button>
    </form>
    <p id="search-status" class="mt-4 text-sm" role="status"></p>
    <p id="search-browse" class="mt-2">${linkTo('../', 'Browse all activities')}</p>
    <noscript><p class="mt-2">Enable JavaScript to search.</p></noscript>
    <ul id="search-results" class="mt-3 space-y-2"></ul>`, '<script type="module" src="../search.mjs"></script>'));

  await writeFile(new URL('search-index.json', searchPath), JSON.stringify(searchItems));
}
