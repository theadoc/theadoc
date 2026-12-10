import { shuffler } from 'd3';
import { isDue, review } from 'theadoc/srs';

/**
 * @typedef {import('theadoc').ProgressEntry} ProgressEntry
 * @typedef {import('theadoc/srs').Card} Card
 */

/** @param {ProgressEntry[]} entries @param {string} topic @returns {Map<string, Card>} */
export function replay(entries, topic) {
  /** @type {Map<string, Card>} */
  const cards = new Map();
  for (const { at, data } of entries) {
    if (data.topic === topic && typeof data.region === 'string' && Number.isFinite(data.score)) {
      review(cards, data.region, new Date(at), data.score);
    }
  }
  return cards;
}

/** @param {string[]} regions @param {Map<string, Card>} cards */
export const introduce = (regions, cards) => regions.filter(id => !cards.has(id)).slice(0, 4);

/**
 * Randomly choose distinct prompts from up to three studied regions and every
 * due region in the selected topic. Each eligible item has the same chance
 * of being asked once it is in the pool.
 * @param {string[]} regions @param {string[]} studied @param {Map<string, Card>} cards
 */
export function chooseRound(regions, studied, cards, now = new Date(), random = Math.random) {
  const shuffle = shuffler(random);
  const due = regions.filter(id => isDue(cards.get(id), now));
  const fresh = shuffle(studied.filter(id => !cards.has(id))).slice(0, 3);
  const pool = shuffle([...due, ...fresh]);
  const min = Math.min(3, pool.length);
  const max = Math.min(5, pool.length);
  return pool.slice(0, min + Math.floor(random() * (max - min + 1)));
}
