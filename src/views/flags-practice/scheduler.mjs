import { learningEvents } from 'vizint/events';
import { isDue, review } from 'vizint/srs';

/** @typedef {{code: string, name: string, path: string, lookalikes: string[], distractors: string[]}} Flag */
/** @typedef {import('vizint/srs').Card} Card */
/** @typedef {import('vizint/events').Event} Event */

/** @param {string} code */
export const factKey = code => 'flags-practice/country/' + code.toLowerCase();

/**
 * @param {Event[]} events
 * @param {string} app
 * @param {Map<string, string>} codesByFact
 */
export function replay(events, app, codesByFact) {
  /** @type {Map<string, Card>} */
  const cards = new Map();
  /** @type {Map<string, number>} */
  const scores = new Map();
  for (const event of learningEvents(events, {
    app, activity: 'flags-practice/', scored: score => score === 0 || score === 1,
  })) {
    const fact = event.targets.find(item => item.kind === 'fact' && codesByFact.has(item.id));
    if (!fact || event.score === undefined) continue;
    const code = /** @type {string} */ (codesByFact.get(fact.id));
    const date = new Date(event.occurredAtMs);
    const wasStruggling = scores.get(code) !== 1;
    review(cards, code, date, event.score);
    const card = cards.get(code);
    if (card && wasStruggling !== (event.score === 0)) card.due = date;
    scores.set(code, event.score);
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
