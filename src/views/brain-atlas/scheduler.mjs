import { createEmptyCard, fsrs, Rating } from 'ts-fsrs';

/**
 * @typedef {import('ts-fsrs').Card} Card
 * @typedef {{ id: string, kind: string, occurredAtMs: number, type: string, score?: number,
 *   origin: { app: string, activity: string }, targets: { kind: string, id: string }[] }} Event
 * @typedef {{ cards: Map<string, Card>, introduced: Set<string>, lastScore: Map<string, number> }} Progress
 * @typedef {{ kind: 'intro', regions: string[] } | { kind: 'question', region: string }} Step
 */

/** Attempts at or above this score count as recalled for scheduling. */
export const PASS = 0.5;
/** New regions are introduced in batches of at most this many, from one curriculum group. */
export const BATCH_SIZE = 3;
/** A batch may come only while at most this many regions are due. */
export const MAX_DUE_FOR_INTRO = 3;
/** The chance of a batch whenever one is allowed; otherwise the step is practice. */
export const INTRO_CHANCE = 0.4;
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
 * The next step of the endless flow. Usually a question on an introduced
 * region, most overdue first (never-answered ones before all others). A batch of
 * up to three new regions from the earliest open curriculum group (those with
 * sourced facts first) may come instead, but only while at most
 * `MAX_DUE_FOR_INTRO` regions are due and every earlier introduction has been
 * answered at least once, and then by chance (always for the very first batch).
 * When nothing is due, the least-remembered region not asked just now comes.
 * @param {Progress} progress @param {{ regions: string[] }[]} groups in curriculum order
 * @param {{ hasFacts: (region: string) => boolean, available: (region: string) => boolean,
 *   recent?: string[], now?: Date, random?: () => number }} options
 * @returns {Step | undefined}
 */
export function pickStep(progress, groups, { hasFacts, available, recent = [], now = new Date(), random = Math.random }) {
  const known = [...progress.introduced].filter(region => available(region));
  const due = known.map(region => ({ region, card: progress.cards.get(region) }))
    .filter(({ card }) => !card || card.due <= now)
    .sort((a, b) => (a.card?.due.getTime() ?? -Infinity) - (b.card?.due.getTime() ?? -Infinity))
    .map(({ region }) => region);
  const unanswered = known.some(region => !progress.cards.has(region));
  const open = groups.map(group => group.regions.filter(region => !progress.introduced.has(region) && available(region)))
    .find(list => list.length) ?? [];
  const batch = open.map((region, i) => ({ region, i }))
    .sort((a, b) => Number(hasFacts(b.region)) - Number(hasFacts(a.region)) || a.i - b.i)
    .slice(0, BATCH_SIZE).map(({ region }) => region);
  if (batch.length && !unanswered && due.length <= MAX_DUE_FOR_INTRO && (!known.length || random() < INTRO_CHANCE)) {
    return { kind: 'intro', regions: batch };
  }
  const fresh = due.filter(region => !recent.includes(region));
  if (fresh.length) return { kind: 'question', region: fresh[0] };
  const weakest = known.filter(region => !recent.includes(region))
    .sort((a, b) => retrievability(progress, a, now) - retrievability(progress, b, now));
  const region = weakest[0] ?? due[0] ?? known[0];
  return region ? { kind: 'question', region } : undefined;
}
