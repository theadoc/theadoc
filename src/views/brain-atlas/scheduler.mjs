import { createEmptyCard, fsrs, Rating } from 'ts-fsrs';

/**
 * @typedef {import('ts-fsrs').Card} Card
 * @typedef {{ id: string, kind: string, occurredAtMs: number, type: string, score?: number,
 *   origin: { app: string, activity: string }, targets: { kind: string, id: string }[] }} Event
 * @typedef {{ cards: Map<string, Card>, introduced: Set<string>, lastScore: Map<string, number> }} Progress
 * @typedef {{ kind: 'intro' | 'question', region: string, isNew?: boolean }} Step
 * @typedef {{ reviews: string[], fresh: string[], queue: { region: string, at: number }[],
 *   learning: Map<string, number>, asked: number, steps: number, recent: string[], done: boolean }} Session
 */

/** Attempts at or above this score count as recalled for scheduling. */
export const PASS = 0.5;
/** Questions per session; introductions do not count. */
export const SESSION_LENGTH = 12;
const MAX_REVIEWS = 8;
const scheduler = fsrs();

export const factKey = (/** @type {string} */ region) => `brain-atlas/${region}`;
export const introActivity = (/** @type {string} */ region) => `brain-atlas/intro/${region}`;
export const attemptActivity = (/** @type {number} */ level) => `brain-atlas/level-${level}`;

/**
 * Rebuilds scheduling state from this view's events. Fact ids in events are full
 * record ids, so `ids` maps them back to region ids.
 * @param {Event[]} events @param {Map<string, string>} ids full fact id → region id
 * @returns {Progress}
 */
export function replay(events, ids) {
  /** @type {Map<string, Card>} */
  const cards = new Map();
  /** @type {Set<string>} */
  const introduced = new Set();
  /** @type {Map<string, number>} */
  const lastScore = new Map();
  const sorted = [...new Map(events.map(event => [event.id, event])).values()]
    .filter(event => event.kind === 'learning-event' && event.origin.activity.startsWith('brain-atlas/'))
    .sort((a, b) => a.occurredAtMs - b.occurredAtMs || a.id.localeCompare(b.id));
  for (const event of sorted) {
    const regions = event.targets.filter(target => target.kind === 'fact' && ids.has(target.id))
      .map(target => /** @type {string} */ (ids.get(target.id)));
    if (event.type === 'engagement') {
      if (event.origin.activity.startsWith('brain-atlas/intro/')) for (const region of regions) introduced.add(region);
      continue;
    }
    if (event.type !== 'attempt' || typeof event.score !== 'number') continue;
    const date = new Date(event.occurredAtMs);
    const rating = event.score >= PASS ? Rating.Good : Rating.Again;
    for (const region of regions) {
      introduced.add(region);
      cards.set(region, scheduler.next(cards.get(region) ?? createEmptyCard(date), date, rating).card);
      lastScore.set(region, event.score);
    }
  }
  return { cards, introduced, lastScore };
}

/**
 * Exercise level from memory stability, one lower after a miss:
 * 1 two far-apart options, 2 four from the same group, 3 four neighbours,
 * 4 find it yourself, 5 slices.
 * @param {Progress} progress @param {string} region @returns {1 | 2 | 3 | 4 | 5}
 */
export function ladderLevel(progress, region) {
  const card = progress.cards.get(region);
  if (!card) return 1;
  const s = card.stability;
  let level = s < 1 ? 1 : s < 3 ? 2 : s < 7 ? 3 : s < 21 ? 4 : 5;
  if ((progress.lastScore.get(region) ?? 1) < PASS) level = Math.max(1, level - 1);
  return /** @type {1 | 2 | 3 | 4 | 5} */ (level);
}

/** Probability of recall now, or 0 for unseen regions. @param {Progress} progress @param {string} region @param {Date} now */
export function retrievability(progress, region, now) {
  const card = progress.cards.get(region);
  return card ? scheduler.get_retrievability(card, now, false) : 0;
}

/**
 * Plans one session: due reviews first, then a few new regions from the
 * earliest open groups, preferring those with sourced facts. Fewer new regions
 * when many reviews are waiting.
 * @param {Progress} progress @param {{ regions: string[] }[]} groups in curriculum order
 * @param {{ hasFacts: (region: string) => boolean, available: (region: string) => boolean, now?: Date }} options
 * @returns {Session}
 */
export function planSession(progress, groups, { hasFacts, available, now = new Date() }) {
  const reviews = [...progress.introduced].filter(region => available(region))
    .map(region => ({ region, card: progress.cards.get(region) }))
    .filter(({ card }) => !card || card.due <= now)
    .sort((a, b) => (a.card?.due.getTime() ?? 0) - (b.card?.due.getTime() ?? 0))
    .slice(0, MAX_REVIEWS).map(({ region }) => region);
  const newCount = reviews.length >= 6 ? 1 : reviews.length >= 3 ? 3 : 4;
  const open = groups.map(group => group.regions.filter(region => !progress.introduced.has(region) && available(region)))
    .filter(list => list.length);
  // Look two groups ahead so regions with facts come early without skipping the build-up.
  const window = open.slice(0, 2).flatMap((list, g) => list.map((region, i) => ({ region, g, i })));
  window.sort((a, b) => Number(hasFacts(b.region)) - Number(hasFacts(a.region)) || a.g - b.g || a.i - b.i);
  const fresh = window.slice(0, newCount).map(({ region }) => region);
  return { reviews, fresh, queue: [], learning: new Map(), asked: 0, steps: 0, recent: [], done: false };
}

/**
 * The next step of a session: re-shows of just-learned regions when their turn
 * has come, then new regions (each an introduction followed by a check)
 * interleaved with reviews. The last question goes to a region the learner is
 * likely to know, so sessions end on a success.
 * @param {Session} session @param {Progress} progress @param {{ now?: Date, intros?: boolean }} [options]
 * @returns {Step | undefined}
 */
export function nextStep(session, progress, { now = new Date() } = {}) {
  if (session.done || session.asked >= SESSION_LENGTH) {
    session.done = true;
    return undefined;
  }
  const last = session.asked === SESSION_LENGTH - 1;
  const ready = session.queue.findIndex(item => item.at <= session.steps);
  if (ready >= 0 && !last) {
    const [item] = session.queue.splice(ready, 1);
    return { kind: 'question', region: item.region };
  }
  if (session.fresh.length && !last && (session.steps % 2 === 0 || !session.reviews.length)) {
    const region = /** @type {string} */ (session.fresh.shift());
    return { kind: 'intro', region, isNew: true };
  }
  if (session.reviews.length && !last) return { kind: 'question', region: /** @type {string} */ (session.reviews.shift()) };
  if (session.queue.length) {
    session.queue.sort((a, b) => a.at - b.at);
    const item = /** @type {{ region: string }} */ (session.queue.shift());
    return { kind: 'question', region: item.region };
  }
  // Nothing planned left: end on the best-known region not asked just now.
  const known = [...progress.introduced].filter(region => !session.recent.includes(region))
    .sort((a, b) => retrievability(progress, b, now) - retrievability(progress, a, now));
  if (!known.length) {
    session.done = true;
    return undefined;
  }
  session.fresh.length = 0;
  session.reviews.length = 0;
  session.asked = SESSION_LENGTH - 1;
  return { kind: 'question', region: known[0] };
}

/**
 * Records an answered question. A region being learned comes back after a few
 * other questions until it has been answered well twice; a missed review comes
 * back once.
 * @param {Session} session @param {string} region @param {number} score
 */
export function recordAnswer(session, region, score) {
  session.asked += 1;
  session.steps += 1;
  session.recent = [region, ...session.recent].slice(0, 3);
  if (session.queue.some(item => item.region === region)) return;
  const learning = session.learning.get(region);
  if (learning !== undefined) {
    const left = score >= PASS ? learning - 1 : Math.max(learning, 1);
    if (left > 0) {
      session.learning.set(region, left);
      session.queue.push({ region, at: session.steps + (score >= PASS ? 3 : 2) });
    } else session.learning.delete(region);
  } else if (score < PASS) session.queue.push({ region, at: session.steps + 3 });
}

/**
 * Counts an introduction as a step and starts learning the region.
 * @param {Session} session @param {string} region
 */
export function recordIntro(session, region) {
  session.steps += 1;
  session.learning.set(region, 2);
}
