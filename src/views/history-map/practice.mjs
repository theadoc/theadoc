// Picks the exercises of a practice round. A round is always five exercises in
// a fixed order: order three events in time, say what happened twice, find a
// year, and place an event on the map. Pure, so tests can check it.
import { isDue, review } from 'theadoc/srs';

/**
 * @typedef {import('theadoc/srs').Card} Card
 * @typedef {'order' | 'what' | 'year' | 'place'} Kind
 * @typedef {'point' | 'region' | 'route'} PlaceMode
 * @typedef {{ id: string, time: number, ask?: { what?: { distractors: string[] }, place?: { target: string } } }} Stop
 * @typedef {{ kind: 'order', stops: string[] } | { kind: 'what' | 'year', stop: string } | { kind: 'place', stop: string, mode: PlaceMode }} Exercise
 * @typedef {import('theadoc').LearningEvent} Event
 * @typedef {{ facts: Map<string, Card>, instances: Map<string, Card>, seen: Map<string, number> }} Progress
 */

/** The kinds of a round, in order. */
export const ROUND = /** @type {const} */ (['order', 'what', 'what', 'year', 'place']);
/** Stops to see before practice is offered. */
export const MIN_SEEN = 4;
/** Where a kind without material borrows from. */
const FALLBACK = { order: ['order', 'year'], what: ['what', 'year'], year: ['year'], place: ['place', 'what', 'year'] };
const MODES = /** @type {Record<string, PlaceMode>} */ ({ point: 'point', polygon: 'region', line: 'route' });

/** What happened at a stop, and where. */
export const storyFact = (/** @type {string} */ story, /** @type {string} */ stop) => `history-map/${story}/${stop}`;
/** When a stop happened. */
export const whenFact = (/** @type {string} */ story, /** @type {string} */ stop) => `history-map/${story}/${stop}/when`;
/** The fact an exercise kind trains. @param {Kind} kind @param {string} story @param {string} stop */
export const factOf = (kind, story, stop) => kind === 'order' || kind === 'year' ? whenFact(story, stop) : storyFact(story, stop);

/**
 * Rebuilds what the learner has seen and practised in one story. Learning
 * events carry `stops` in their data: a visit has no score, an attempt has a score and
 * the exercise kind.
 * @param {Event[]} events @param {string} story @returns {Progress}
 */
export function replay(events, story) {
  /** @type {Progress} */
  const progress = { facts: new Map(), instances: new Map(), seen: new Map() };
  for (const { at, data, score } of events) {
    if (data?.lesson !== story || !Array.isArray(data.stops)) continue;
    if (score === undefined) {
      for (const stop of data.stops) progress.seen.set(stop, at);
      continue;
    }
    const date = new Date(at);
    for (const stop of data.stops) {
      review(progress.facts, factOf(data.exercise, story, stop), date, score);
      review(progress.instances, `${data.exercise}/${stop}`, date, score);
    }
  }
  return progress;
}

/** Placement mode for a stop's place target. @param {Stop} stop @param {Record<string, { shape: string }>} entities */
export const placeMode = (stop, entities) => stop.ask?.place ? MODES[entities[stop.ask.place.target]?.shape] : undefined;

/**
 * The five exercises of a round. Each slot prefers stops seen since the last
 * practice started, then stops seen before, then unseen ones; within those,
 * exercises never done, then due ones. Stops differ across the round where
 * that does not mean falling back to a less recently seen one.
 * @param {{ story: string, stops: Stop[], entities: Record<string, { shape: string }>, progress: Progress,
 *   since?: number, now?: Date, random?: () => number }} options
 * @returns {Exercise[]}
 */
export function buildRound({ story, stops, entities, progress, since = 0, now = new Date(), random = Math.random }) {
  const noise = new Map(stops.map(stop => [stop.id, random()]));
  /** @param {Kind} kind @param {Stop} stop */
  const rank = (kind, stop) => {
    const seenAt = progress.seen.get(stop.id);
    const seen = seenAt === undefined ? 2 : seenAt >= since ? 0 : 1;
    const instance = progress.instances.get(`${kind}/${stop.id}`);
    const fresh = !instance ? 0 : isDue(progress.facts.get(factOf(kind, story, stop.id)), now) ? 1 : 2;
    return seen * 3 + fresh + /** @type {number} */ (noise.get(stop.id)) * 0.5;
  };
  /** @param {Kind} kind @param {Stop} stop */
  const eligible = (kind, stop) => kind === 'what' ? Boolean(stop.ask?.what) : kind === 'place' ? Boolean(placeMode(stop, entities)) : true;
  /** @type {Set<string>} */
  const used = new Set();
  /** @param {Kind} kind @param {(stop: Stop) => boolean} [filter] */
  const best = (kind, filter = () => true) => {
    // Reusing a stop costs less than a step down in how recently it was seen.
    const cost = (/** @type {Stop} */ stop) => rank(kind, stop) + (used.has(stop.id) ? 1.5 : 0);
    return stops.filter(stop => eligible(kind, stop) && filter(stop)).sort((a, b) => cost(a) - cost(b))[0];
  };

  /** @type {Exercise[]} */
  const round = [];
  for (const slot of ROUND) {
    if (slot === 'order') {
      /** @type {Stop[]} */
      const picked = [];
      for (let i = 0; i < 3; i++) {
        // Distinct years, so there is one right order.
        const stop = best('order', s => picked.every(other => other.id !== s.id && other.time !== s.time));
        if (stop) picked.push(stop);
      }
      picked.forEach(stop => used.add(stop.id));
      if (picked.length === 3) { round.push({ kind: 'order', stops: picked.map(stop => stop.id) }); continue; }
    }
    for (const kind of /** @type {Kind[]} */ (FALLBACK[slot])) {
      if (kind === 'order') continue;
      let stop;
      if (kind === 'place') {
        // A random mode among those the story offers, then the best stop for it.
        const modes = [...new Set(stops.map(s => placeMode(s, entities)).filter(Boolean))];
        const mode = modes[Math.floor(random() * modes.length)];
        stop = mode && best('place', s => placeMode(s, entities) === mode);
      } else {
        stop = best(kind);
      }
      if (!stop) continue;
      used.add(stop.id);
      round.push(kind === 'place' ? { kind, stop: stop.id, mode: /** @type {PlaceMode} */ (placeMode(stop, entities)) } : { kind, stop: stop.id });
      break;
    }
  }
  return round;
}

/**
 * The right answer and three distractors, shuffled.
 * @param {{ core: string, ask?: { what?: { distractors: string[] } } }} stop @param {() => number} [random]
 */
export function whatOptions(stop, random = Math.random) {
  const pool = shuffle(stop.ask?.what?.distractors ?? [], random).slice(0, 3);
  return shuffle([stop.core, ...pool], random);
}

/** @template T @param {T[]} list @param {() => number} random @returns {T[]} */
export function shuffle(list, random = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Exercises in a daily: all place or sketch, one story each where there are enough. */
export const DAILY_SIZE = 5;

/**
 * The stories of a daily, picked by the seeded random from all of them: at
 * most one per exercise, so it loads only the packs it asks about.
 * @param {string[]} ids @param {() => number} random
 */
export const dailyStories = (ids, random) => shuffle([...ids].sort(), random).slice(0, DAILY_SIZE);

/**
 * A daily: five events to place or sketch on the map, the same for everyone
 * with the same random. Exercise `i` comes from story `i` mod their count,
 * never the same event twice. Call with the random that picked the stories.
 * @param {{ stories: { id: string, stops: Stop[], entities: Record<string, { shape: string }> }[], random: () => number }} options
 * @returns {({ kind: 'place', stop: string, mode: PlaceMode, story: string })[]}
 */
export function dailyRound({ stories, random }) {
  const pools = stories.map(({ stops, entities }) => shuffle(stops.filter(stop => placeMode(stop, entities)), random));
  const out = [];
  for (let i = 0; out.length < DAILY_SIZE && pools.some(pool => pool.length); i++) {
    const at = i % stories.length;
    const stop = pools[at].shift();
    if (!stop) continue;
    const { id, entities } = stories[at];
    out.push({ kind: /** @type {const} */ ('place'), stop: stop.id, mode: /** @type {PlaceMode} */ (placeMode(stop, entities)), story: id });
  }
  return out;
}
