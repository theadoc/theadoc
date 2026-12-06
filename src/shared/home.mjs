// The front page: fills the recent row from what this learner opened lately,
// picks which tag rows to show, and gives mouse users arrow buttons to scroll
// a row. The rows are built ahead of time and scroll without this script;
// without it, the largest tag rows show.
import { cardHTML } from './card.mjs';
import { readOpened } from './storage.mjs';
import { tagKey } from './tags.mjs';

const arrowIcon = step => `<svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${step < 0 ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6'}"/></svg>`;

/** @param {HTMLElement} scroller */
function addArrows(scroller) {
  const row = scroller.querySelector('.home-row');
  const title = scroller.closest('section')?.querySelector('h2')?.textContent ?? 'row';
  const arrows = [-1, 1].map(step => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'home-arrow btn btn-circle btn-sm border-base-300 bg-base-100 shadow-sm';
    button.dataset.step = String(step);
    button.setAttribute('aria-label', `Scroll ${title} ${step < 0 ? 'back' : 'forward'}`);
    button.innerHTML = arrowIcon(step);
    button.addEventListener('click', () => row.scrollBy({ left: step * row.clientWidth * 0.9, behavior: 'smooth' }));
    scroller.append(button);
    return button;
  });
  const update = () => {
    arrows[0].hidden = row.scrollLeft <= 1;
    arrows[1].hidden = row.scrollLeft + row.clientWidth >= row.scrollWidth - 1;
  };
  row.addEventListener('scroll', update, { passive: true });
  new ResizeObserver(update).observe(row);
}

/**
 * @param {{ view: string }[]} opened most recent first
 * @param {Map<string, { path: string, label: string, description: string, preview?: string, tags?: string[] }>} cards
 */
function fillRecent(opened, cards) {
  const section = /** @type {HTMLElement | null} */ (document.querySelector('[data-row="recent"]'));
  if (!section) return;
  const limit = Number(section.dataset.limit) || 20;
  const shown = opened.map(({ view }) => cards.get(`${view}/`)).filter(item => item !== undefined).slice(0, limit);
  if (!shown.length) return;
  /** @type {HTMLElement} */ (section.querySelector('.home-row')).innerHTML = shown.map(({ path, label, description, preview }) =>
    cardHTML({ path, title: label, description, preview })).join('');
  section.hidden = false;
}

/**
 * Picks as many tag rows as the build shows, at random, weighted: a larger
 * tag weighs more, and a tag of the views this learner opened lately weighs
 * up to three times as much. The picked rows go in the order they were drawn.
 * @param {Map<string, number>} affinity tag key → share of recent views that carry it
 */
function pickTagRows(affinity, random = Math.random) {
  const rows = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('[data-row="tag"]')]);
  const show = rows.filter(row => !row.hidden).length;
  if (!rows.length || show >= rows.length) return;
  const pool = rows.map(row => ({
    row, weight: Math.sqrt(Number(row.dataset.size) || 1) * (1 + 2 * (affinity.get(row.dataset.tag ?? '') ?? 0)),
  }));
  const picked = [];
  while (picked.length < show && pool.length) {
    let at = random() * pool.reduce((sum, { weight }) => sum + weight, 0);
    const found = pool.findIndex(({ weight }) => (at -= weight) < 0);
    const index = found < 0 ? pool.length - 1 : found;
    picked.push(pool.splice(index, 1)[0].row);
  }
  const anchor = rows[0];
  const marker = document.createComment('tag rows');
  anchor.before(marker);
  for (const row of rows) row.hidden = !picked.includes(row);
  marker.after(...picked, ...rows.filter(row => !picked.includes(row)));
  marker.remove();
}

/** @param {{ view: string }[]} opened @param {Map<string, { tags?: string[] }>} cards */
function tagAffinity(opened, cards) {
  const recent = opened.slice(0, 10).map(({ view }) => cards.get(`${view}/`)).filter(item => item !== undefined);
  /** @type {Map<string, number>} */
  const affinity = new Map();
  for (const item of recent) {
    for (const key of new Set((item.tags ?? []).map(tagKey))) affinity.set(key, (affinity.get(key) ?? 0) + 1 / recent.length);
  }
  return affinity;
}

const finePointer = matchMedia('(pointer: fine)').matches;
const [opened, index] = await Promise.all([
  readOpened().catch(() => []),
  fetch('./learn/search-index.json').then(response => response.json()).catch(() => []),
]);
const cards = new Map(index.map(item => [item.path, item]));
fillRecent(opened, cards);
pickTagRows(tagAffinity(opened, cards));
if (finePointer) for (const scroller of document.querySelectorAll('.home-scroller')) addArrows(/** @type {HTMLElement} */ (scroller));
