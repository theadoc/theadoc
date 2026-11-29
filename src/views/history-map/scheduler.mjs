import { createEmptyCard, fsrs, Rating } from 'ts-fsrs';

/**
 * @typedef {import('ts-fsrs').Card} Card
 * @typedef {'identify' | 'locate' | 'place' | 'when'} ExerciseType
 * @typedef {{ type: ExerciseType, entity: string, year?: number, fact: string }} Item
 * @typedef {{ id: string, kind: string, occurredAtMs: number, type: string, score?: number,
 *   origin: { app: string, activity: string }, targets: { kind: string, id: string }[] }} Event
 * @typedef {{ facts: Map<string, Card>, instances: Map<string, Card>, explored: Set<string> }} Progress
 */

/** Attempts at or above this score count as recalled for scheduling. */
export const PASS = 0.5;
export const SESSION_LENGTH = 10;
const recognition = new Set(['identify', 'locate']);
const scheduler = fsrs();

/** Fact keys, relative to the app, as `target('fact', key)` expects them. */
export const identityKey = (/** @type {string} */ lesson, /** @type {string} */ entity) => `history-map/${lesson}/${entity}`;
export const whenKey = (/** @type {string} */ lesson, /** @type {string} */ entity, /** @type {number} */ year) => `history-map/${lesson}/${entity}/at-${year}`;
export const activityFor = (/** @type {string} */ lesson, /** @type {Item} */ item) => `history-map/${lesson}/${item.type}`;
export const stopActivity = (/** @type {string} */ lesson, /** @type {number} */ index) => `history-map/${lesson}/stop/${index + 1}`;
export const instanceKey = (/** @type {Item} */ item) => `${item.type}/${item.entity}/${item.year ?? ''}`;

/** Every practisable item of a normalized lesson. @param {string} lessonId @param {any} lesson @returns {Item[]} */
export function lessonItems(lessonId, lesson) {
  /** @type {Item[]} */
  const items = [];
  for (const [entity, { practice = {} }] of /** @type {[string, any][]} */ (Object.entries(lesson.entities))) {
    for (const type of /** @type {ExerciseType[]} */ (['identify', 'locate', 'place'])) {
      if (practice[type]) items.push({ type, entity, fact: identityKey(lessonId, entity) });
    }
    for (const year of practice.when?.years ?? []) items.push({ type: 'when', entity, year, fact: whenKey(lessonId, entity, year) });
  }
  return items;
}

/**
 * Rebuilds scheduling state from this view's events. Fact ids in events are full
 * record ids, so `ids` maps them back to app-relative keys.
 * @param {Event[]} events @param {string} lessonId @param {Map<string, string>} ids full id → key
 * @returns {Progress}
 */
export function replay(events, lessonId, ids) {
  /** @type {Map<string, Card>} */
  const facts = new Map();
  /** @type {Map<string, Card>} */
  const instances = new Map();
  /** @type {Set<string>} */
  const explored = new Set();
  const prefix = `history-map/${lessonId}/`;
  const sorted = [...new Map(events.map(event => [event.id, event])).values()]
    .filter(event => event.kind === 'learning-event' && event.origin.activity.startsWith(prefix))
    .sort((a, b) => a.occurredAtMs - b.occurredAtMs || a.id.localeCompare(b.id));
  for (const event of sorted) {
    const keys = event.targets.filter(target => target.kind === 'fact' && ids.has(target.id)).map(target => /** @type {string} */ (ids.get(target.id)));
    if (event.type === 'engagement') {
      if (event.origin.activity.startsWith(`${prefix}stop/`)) for (const key of keys) explored.add(key);
      continue;
    }
    if (event.type !== 'attempt' || typeof event.score !== 'number') continue;
    const date = new Date(event.occurredAtMs);
    const rating = event.score >= PASS ? Rating.Good : Rating.Again;
    /** @param {Map<string, Card>} cards @param {string} key */
    const update = (cards, key) => cards.set(key, scheduler.next(cards.get(key) ?? createEmptyCard(date), date, rating).card);
    const type = event.origin.activity.slice(prefix.length);
    for (const key of keys) {
      update(facts, key);
      const [, , entity, at] = key.split('/');
      update(instances, `${type}/${entity}/${at ? at.slice(3) : ''}`);
    }
  }
  return { facts, instances, explored };
}

/** @template T @param {T[]} list @param {() => number} random @returns {T} */
const pick = (list, random) => list[Math.floor(random() * list.length)];

/**
 * The next item: due reviews first, then unseen facts, then anything. A fact's
 * first appearance prefers recognition (identify, locate) over production.
 * @param {Item[]} items @param {Progress} progress
 * @param {{ exploredOnly?: boolean, last?: Item, now?: Date, random?: () => number }} [options]
 * @returns {Item | undefined}
 */
export function nextItem(items, progress, { exploredOnly = false, last, now = new Date(), random = Math.random } = {}) {
  const scope = exploredOnly ? items.filter(item => progress.explored.has(item.fact)) : items;
  if (!scope.length) return undefined;
  const others = last ? scope.filter(item => item.entity !== last.entity) : scope;
  const pool = others.length ? others : scope;
  const due = (/** @type {Card | undefined} */ card) => Boolean(card && card.due <= now);
  const reviews = pool.filter(item => due(progress.facts.get(item.fact)));
  const unseen = pool.filter(item => !progress.facts.has(item.fact));
  const chosen = reviews.length ? reviews : unseen.length ? unseen : pool;
  const facts = [...new Set(chosen.map(item => item.fact))];
  const fact = pick(facts, random);
  let candidates = chosen.filter(item => item.fact === fact);
  if (!progress.facts.has(fact) && candidates.some(item => recognition.has(item.type))) {
    candidates = candidates.filter(item => recognition.has(item.type));
  }
  const fresh = candidates.filter(item => !progress.instances.has(instanceKey(item)));
  const dueInstances = candidates.filter(item => due(progress.instances.get(instanceKey(item))));
  return pick(dueInstances.length ? dueInstances : fresh.length ? fresh : candidates, random);
}
