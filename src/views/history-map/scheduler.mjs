import { isDue, review } from 'theadoc/srs';

/**
 * @typedef {import('theadoc/srs').Card} Card
 * @typedef {'identify' | 'locate' | 'place' | 'when'} ExerciseType
 * @typedef {{ type: ExerciseType, entity: string, year?: number, fact: string }} Item
 * @typedef {import('theadoc').ProgressEntry} Event
 * @typedef {{ facts: Map<string, Card>, instances: Map<string, Card>, explored: Set<string> }} Progress
 */

export const SESSION_LENGTH = 10;
const recognition = new Set(['identify', 'locate']);

/** Review keys owned by this lesson. */
export const identityKey = (/** @type {string} */ lesson, /** @type {string} */ entity) => `history-map/${lesson}/${entity}`;
export const whenKey = (/** @type {string} */ lesson, /** @type {string} */ entity, /** @type {number} */ year) => `history-map/${lesson}/${entity}/at-${year}`;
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
 * Rebuilds scheduling state for one lesson.
 * @param {Event[]} events @param {string} lessonId
 * @returns {Progress}
 */
export function replay(events, lessonId) {
  /** @type {Map<string, Card>} */
  const facts = new Map();
  /** @type {Map<string, Card>} */
  const instances = new Map();
  /** @type {Set<string>} */
  const explored = new Set();
  for (const { at, data } of events) {
    if (data.lesson !== lessonId) continue;
    const { keys, score, exercise: type } = data;
    if (score === undefined) {
      for (const key of keys) explored.add(key);
      continue;
    }
    const date = new Date(at);
    for (const key of keys) {
      review(facts, key, date, score);
      const [, , entity, at] = key.split('/');
      review(instances, `${type}/${entity}/${at ? at.slice(3) : ''}`, date, score);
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
  const due = (/** @type {Card | undefined} */ card) => isDue(card, now);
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
