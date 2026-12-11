import { isDue, review } from 'theadoc/srs';

/** @typedef {{code: string, name: string, path: string, lookalikes: string[], distractors: string[], wikidata: string}} Flag */
/** @typedef {import('theadoc/srs').Card} Card */
/** @typedef {import('theadoc').LearningEvent} Event */

/**
 * @param {Event[]} events
 */
export function replay(events) {
  /** @type {Map<string, Card>} */
  const cards = new Map();
  /** @type {Map<string, number>} */
  const scores = new Map();
  for (const { at, data, score } of events) {
    const code = data?.country;
    if (typeof code !== 'string' || score === undefined) continue;
    const date = new Date(at);
    const wasStruggling = scores.get(code) !== 1;
    review(cards, code, date, score);
    const card = cards.get(code);
    if (card && wasStruggling !== (score < 0)) card.due = date;
    scores.set(code, score);
  }
  return cards;
}

/** @template T @param {T[]} pool @param {() => number} random */
const pick = (pool, random) => pool[Math.floor(random() * pool.length)];

/**
 * @param {Map<string, Flag>} flags
 * @param {Map<string, Card>} cards
 * @param {string | undefined} last
 */
export function draw(flags, cards, last, now = new Date(), random = Math.random) {
  if (flags.size < 2) return;
  const all = [...flags.values()];
  const candidates = all.filter(flag => flag.code !== last);
  const due = candidates.filter(flag => isDue(cards.get(flag.code), now));
  const unseen = candidates.filter(flag => !cards.has(flag.code));
  const [preferred, fallback] = random() < 0.7 ? [due, unseen] : [unseen, due];
  const flag = pick(preferred.length ? preferred : fallback, random);
  if (!flag) return;
  let other;
  for (const codes of [flag.lookalikes, flag.distractors]) {
    const pool = codes.flatMap(code => flags.get(code) ?? []);
    if (pool.length && random() < 2 / 3) {
      other = pick(pool, random);
      break;
    }
  }
  other ??= pick(all.filter(candidate => candidate !== flag), random);
  return { flag, other, options: random() < 0.5 ? [flag, other] : [other, flag] };
}
