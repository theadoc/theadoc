// The rows of the front page, from src/home.yml, the catalog and git history.
// Every row holds at most `limit` views, so the page keeps its size however
// many views there are; a cut-off row links to the rest.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

const kinds = ['recent', 'added', 'updated', 'views', 'tags'];
// Files whose changes are not changes to what a view does.
const notCode = new Set(['view.yml', 'preview.png', 'og.png']);

/**
 * Validates the row config against the catalog's slugs.
 * @param {unknown} config @param {Set<string>} slugs
 * @returns {{ limit: number, rows: any[] }}
 */
export function validateHome(config, slugs) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Expected a mapping');
  const { limit = 20, rows } = /** @type {any} */ (config);
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Expected a positive whole limit');
  if (!Array.isArray(rows)) throw new Error('Expected rows');
  for (const row of rows) {
    if (!row || !kinds.includes(row.kind)) throw new Error(`Unknown row kind ${row?.kind}`);
    if ('limit' in row && (!Number.isSafeInteger(row.limit) || row.limit < 1)) throw new Error('Expected a positive whole limit');
    if (row.kind === 'tags') {
      if (!Array.isArray(row.tags) || !row.tags.length || row.tags.some(tag => typeof tag !== 'string' || !tag.trim())) {
        throw new Error('Expected tags for a tags row');
      }
      continue;
    }
    if (typeof row.title !== 'string' || !row.title.trim()) throw new Error(`Expected a title for a ${row.kind} row`);
    if (row.kind === 'views') {
      if (!Array.isArray(row.views) || !row.views.length) throw new Error(`Expected views for row ${row.title}`);
      for (const slug of row.views) if (!slugs.has(slug)) throw new Error(`Unknown view ${slug} in row ${row.title}`);
    }
  }
  return { limit, rows };
}

/**
 * Reads `git log --format=%x00%ct --name-only` output, newest commit first,
 * into the time each view was added and its code last changed.
 * @param {string} log @returns {Map<string, { added: number, updated?: number }>}
 */
export function parseViewLog(log) {
  /** @type {Map<string, { added: number, updated?: number }>} */
  const dates = new Map();
  /** @type {Map<string, number>} */
  const changed = new Map();
  for (const commit of log.split('\0').slice(1)) {
    const [time, ...files] = commit.split('\n').map(line => line.trim()).filter(Boolean);
    const at = Number(time) * 1000;
    for (const file of files) {
      const match = /^src\/views\/([^/]+)\/(.+)$/.exec(file);
      if (!match) continue;
      const [, slug, name] = match;
      // Newest first: the last time seen is the oldest.
      if (name === 'view.yml') dates.set(slug, { added: at });
      else if (!notCode.has(name) && !changed.has(slug)) changed.set(slug, at);
    }
  }
  for (const [slug, date] of dates) {
    const at = changed.get(slug);
    if (at !== undefined && at > date.added) date.updated = at;
  }
  return dates;
}

/** @param {URL} root */
function viewDates(root) {
  try {
    return parseViewLog(execFileSync('git', ['log', '--format=%x00%ct', '--name-only', '--', 'src/views'],
      { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch {
    console.warn('No git history: the front page leaves out new and updated views.');
    return undefined;
  }
}

/**
 * @typedef {{ slug: string, title: string, tags?: string[] }} Entry
 * @typedef {{ kind: string, title: string, views: Entry[], more?: string, limit?: number }} Row
 */

/**
 * Turns the row config into rows of catalog entries. Empty rows are left out,
 * except the recent row, which the browser fills.
 * @param {{ limit: number, rows: any[] }} home @param {Entry[]} entries
 * @param {Map<string, { added: number, updated?: number }> | undefined} dates
 * @param {number} [now] when a view not committed yet counts as added
 * @returns {Row[]}
 */
export function homeRows({ limit, rows }, entries, dates, now = Date.now()) {
  const bySlug = new Map(entries.map(entry => [entry.slug, entry]));
  /** @type {Row[]} */
  const out = [];
  // Views shown as new are left out of the updated row.
  const shownNew = new Set();
  const add = (kind, title, views, more, most = limit) => {
    if (views.length) out.push({ kind, title, views: views.slice(0, most), ...(views.length > most && more ? { more } : {}) });
  };
  const newest = (time) => entries.map(entry => ({ entry, at: time(entry.slug) }))
    .filter(({ at }) => at !== undefined).sort((a, b) => b.at - a.at).map(({ entry }) => entry);
  for (const row of rows) {
    const most = row.limit ?? limit;
    if (row.kind === 'recent') out.push({ kind: 'recent', title: row.title, views: [], limit: most });
    if (row.kind === 'views') add('views', row.title, row.views.map(slug => bySlug.get(slug)), undefined, most);
    if (row.kind === 'added' && dates) {
      const views = newest(slug => dates.get(slug)?.added ?? now).slice(0, most);
      for (const { slug } of views) shownNew.add(slug);
      add('added', row.title, views, undefined, most);
    }
    if (row.kind === 'updated' && dates) {
      add('updated', row.title, newest(slug => (shownNew.has(slug) ? undefined : dates.get(slug)?.updated)), undefined, most);
    }
    if (row.kind === 'tags') {
      for (const tag of row.tags) {
        const key = tag.toLowerCase();
        const views = entries.filter(entry => (entry.tags ?? []).some(other => other.toLowerCase() === key));
        add('tag', tag[0].toUpperCase() + tag.slice(1), views, `learn/?tag=${encodeURIComponent(tag)}`, most);
      }
    }
  }
  return out;
}

/** @param {Entry[]} entries @param {URL} root */
export function loadHomeRows(entries, root) {
  const file = new URL('src/home.yml', root);
  try {
    const home = validateHome(parse(readFileSync(file, 'utf8')), new Set(entries.map(entry => entry.slug)));
    return homeRows(home, entries, viewDates(root));
  } catch (error) {
    throw new Error(`${file.pathname}: ${error.message}`, { cause: error });
  }
}
