// Picks the ten cities of a round and replays the learner's history into FSRS
// cards. Pure, so tests can check it.
//
// A round holds at most MAX_SEEN cities seen before (the most overdue due ones
// first), and, when any are due, prefers at most ROUND_SIZE - MIN_REVIEWS new
// ones. New cities lean towards the most populous. Every round includes a city
// from each population tier (top 25, 100, 250), and all its cities lie within
// VIEW_RADIUS of one centre, so they fit on the globe without turning it.
//
// The centre is chosen for MIN_REVIEWS due cities in view (more add nothing)
// and for unseen ground, so the view moves on to sides the learner has not seen
// instead of returning to where their due cities pile up. Once the whole globe
// is seen, unseen ground is even everywhere and the most forgotten cities win.
import { isDue, retrievability, review } from 'theadoc/srs';
import { angle } from 'theadoc/globe';
import { meanPoint, spherePoints } from './geometry.mjs';
import { band } from './scoring.mjs';

/**
 * @typedef {import('theadoc/srs').Card} Card
 * @typedef {import('./geometry.mjs').LonLat} LonLat
 * @typedef {{ id: string, name: string, label: string, country: string, lon: number, lat: number, pop: number,
 *   capital: boolean, rank: number, wikidata?: string }} City
 * @typedef {import('theadoc').LearningEvent} Event
 * @typedef {{ ids: string[], center: LonLat }} Round
 */

export const ROUND_SIZE = 10;
export const MAX_SEEN = 7;
/** With any city due, rounds prefer at least this many seen cities, so at most ROUND_SIZE minus this new ones. */
export const MIN_REVIEWS = 3;
/** Population tiers a round always covers, as top-n ranks. */
export const TIERS = [25, 100, 250];
/** Largest distance from the round's centre, in degrees: the visible face, minus a margin at its edge. */
export const VIEW_RADIUS = 70;
const CENTERS = 40;
/**
 * How a candidate centre is valued once it fills a round and covers the tiers:
 * per due city in view up to MIN_REVIEWS, for the population-weighted share of
 * unseen cities in view, and per unit of forgetting (1 - recall) among the due picks.
 */
export const WEIGHTS = { review: 30, explore: 300, forgotten: 20 };

/** FSRS cards per city id, from progress entries `{ city, km }`. @param {Event[]} events */
export function replay(events) {
  /** @type {Map<string, Card>} */
  const cards = new Map();
  for (const { at, data } of events) {
    if (typeof data?.city !== 'string' || typeof data.km !== 'number' || !Number.isFinite(data.km)) continue;
    review(cards, data.city, new Date(at), band(data.km).score);
  }
  return cards;
}

/** Fisher–Yates on a copy. @template T @param {T[]} items @param {() => number} random */
export function shuffle(items, random) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * @param {{ cities: City[], cards: Map<string, Card>, now?: Date, random?: () => number, size?: number }} options
 * @returns {Round}
 */
export function buildRound({ cities, cards, now = new Date(), random = Math.random, size = ROUND_SIZE }) {
  const recall = new Map([...cards].map(([id, card]) => [id, retrievability(card, now)]));
  const byRecall = (/** @type {City} */ a, /** @type {City} */ b) => /** @type {number} */ (recall.get(a.id)) - /** @type {number} */ (recall.get(b.id));
  const due = cities.filter(city => isDue(cards.get(city.id), now)).sort(byRecall);
  const resting = cities.filter(city => cards.has(city.id) && !isDue(cards.get(city.id), now)).sort(byRecall);
  // Unseen cities, big ones first but mixed: a city ~4x further down the list can come first.
  const order = new Map(cities.map(city => [city.id, Math.log(city.rank) + random() * 1.4]));
  const fresh = cities.filter(city => !cards.has(city.id))
    .sort((a, b) => /** @type {number} */ (order.get(a.id)) - /** @type {number} */ (order.get(b.id)));

  const centers = [
    ...spherePoints(CENTERS),
    ...due.slice(0, 6).map(at),
    ...shuffle(cities.filter(city => city.rank <= TIERS[0]), random).slice(0, 6).map(at),
  ];
  let best = /** @type {{ picked: City[], center: LonLat, value: number } | undefined} */ (undefined);
  for (const center of centers) {
    const near = (/** @type {City} */ city) => angle(center, at(city)) <= VIEW_RADIUS * Math.PI / 180;
    const picked = pick(due.filter(near), fresh.filter(near), resting.filter(near), cities.filter(near), size);
    const met = TIERS.filter((_, i) => tierMatch(picked).length > i).length;
    const duePicks = picked.filter(city => isDue(cards.get(city.id), now));
    const forgotten = duePicks.reduce((sum, city) => sum + 1 - /** @type {number} */ (recall.get(city.id)), 0);
    let weight = 0, unseen = 0;
    for (const city of cities) {
      if (!near(city)) continue;
      weight += city.rank ** -0.5;
      if (!cards.has(city.id)) unseen += city.rank ** -0.5;
    }
    const value = (picked.length === size ? 1e6 : picked.length * 1e4) + met * 1e3
      + Math.min(duePicks.length, MIN_REVIEWS) * WEIGHTS.review
      + (weight ? unseen / weight : 0) * WEIGHTS.explore
      + forgotten * WEIGHTS.forgotten + random();
    if (!best || value > best.value) best = { picked, center, value };
  }
  const { picked, center } = /** @type {NonNullable<typeof best>} */ (best);
  const mean = meanPoint(picked.map(at));
  const fits = picked.every(city => angle(mean, at(city)) <= VIEW_RADIUS * Math.PI / 180);
  return { ids: shuffle(picked, random).map(city => city.id), center: fits ? mean : center };
}

/** @param {City} city @returns {LonLat} */
const at = city => [city.lon, city.lat];

/**
 * Fills a round from the cities near one centre, then makes sure it covers
 * every population tier. Pools are in priority order.
 * @param {City[]} due @param {City[]} fresh @param {City[]} resting @param {City[]} all @param {number} size
 */
function pick(due, fresh, resting, all, size) {
  const reviews = due.slice(0, Math.min(MAX_SEEN, size));
  const added = fresh.slice(0, size - reviews.length);
  // Too few new cities nearby: take seen ones, resting before more due ones.
  for (const city of [...resting, ...due.slice(MAX_SEEN)]) {
    if (reviews.length + added.length >= size) break;
    added.push(city);
  }
  let picked = [...reviews, ...added];
  const isNew = new Set(fresh.map(city => city.id));
  // Missing tiers: swap in the best candidate for the smallest missing tier,
  // in place of the latest pick that no tier needs. A seen candidate replaces
  // a seen pick once MAX_SEEN are in, so the cap holds.
  for (let guard = 0; guard < TIERS.length; guard++) {
    const matched = tierMatch(picked);
    if (matched.length === TIERS.length) break;
    const tier = TIERS[matched.length];
    const candidate = [...fresh, ...due, ...resting, ...all].find(city => city.rank <= tier && !picked.includes(city));
    if (!candidate) break;
    if (picked.length < size) { picked = [...picked, candidate]; continue; }
    const seen = picked.filter(city => !isNew.has(city.id)).length;
    const mustBeSeen = !isNew.has(candidate.id) && seen >= MAX_SEEN;
    const spare = [...picked].reverse().find(city => !matched.includes(city) && (!mustBeSeen || !isNew.has(city.id)));
    if (!spare) break;
    picked = picked.map(city => city === spare ? candidate : city);
  }
  return picked;
}

/**
 * Distinct cities covering the tiers in order, as far as they go: the first
 * covers the top 25, the next the top 100, and so on. Tiers nest, so taking
 * the smallest tier first and any city in it is optimal.
 * @param {City[]} picked
 */
export function tierMatch(picked) {
  /** @type {City[]} */
  const matched = [];
  for (const tier of TIERS) {
    const city = picked.filter(c => c.rank <= tier && !matched.includes(c)).sort((a, b) => b.rank - a.rank)[0];
    if (!city) break;
    matched.push(city);
  }
  return matched;
}
