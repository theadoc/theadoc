// Matching and ranking for the learning-material search. The search page
// (search.mjs) and the header search (header-search.mjs) both use it, so a
// query finds the same views in the same order in both places.

/** @param {string} text */
export const normalize = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

const aliases = new Map([['math', 'mathematics'], ['mathematics', 'math']]);
const alphabetical = new Intl.Collator('en', { sensitivity: 'base' });

/**
 * @typedef {{ label: string, description?: string, tags?: string[], path: string, preview?: string }} SearchItem
 * @typedef {SearchItem & { title: string, text: string, terms: string[] }} IndexedItem
 */

/** @param {SearchItem[]} items @returns {IndexedItem[]} */
export function prepareIndex(items) {
  return items.map(item => ({
    ...item, title: normalize(item.label), text: normalize(item.description ?? ''),
    terms: (item.tags ?? []).map(normalize),
  }));
}

/** @type {Map<string, Promise<IndexedItem[]>>} */
const requests = new Map();

/** Fetches the index once per address; a failed fetch is tried again next time. @param {string | URL} url */
export function loadIndex(url) {
  const key = new URL(url, location.href).href;
  let request = requests.get(key);
  if (!request) {
    request = fetch(key).then(async response => {
      if (!response.ok) throw new Error('Search index unavailable');
      return prepareIndex(await response.json());
    });
    request.catch(() => requests.delete(key));
    requests.set(key, request);
  }
  return request;
}

/**
 * Views that match every word of the query, best first: exact titles, then
 * words found in titles, then in tags, then only in descriptions.
 * @param {IndexedItem[]} index @param {string} query @param {string} [tag]
 */
export function findMatches(index, query, tag = '') {
  const text = normalize(query).replace(/\s+/g, ' ');
  const wanted = normalize(tag);
  if (!text && !wanted) return [];
  const words = text ? text.split(' ') : [];
  const includes = (field, word) => field.includes(word) || (aliases.has(word) && field.includes(aliases.get(word)));
  const rank = item => {
    if (text && item.title === text) return -1;
    return words.reduce((total, word) => total + (includes(item.title, word) ? 0
      : item.terms.some(term => includes(term, word)) ? 1 : 2), 0);
  };
  return index
    .filter(item => (!wanted || item.terms.includes(wanted))
      && words.every(word => [item.title, ...item.terms, item.text].some(field => includes(field, word))))
    .map(item => ({ item, rank: rank(item) }))
    .sort((a, b) => a.rank - b.rank || alphabetical.compare(a.item.label, b.item.label))
    .map(({ item }) => item);
}
