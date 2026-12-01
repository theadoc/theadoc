import { learningEvents } from 'vizint/events';
import { isDue, retrievability, review } from 'vizint/srs';

/**
 * The learner model: one FSRS card per flemma, rebuilt from the event history.
 * The probability that the learner knows a flemma is the card's retrievability,
 * or, for a flemma never seen, a prior from its frequency rank around the
 * placement level K: rank K is a coin flip.
 *
 * @typedef {import('vizint/srs').Card} Card
 * @typedef {import('vizint/events').Event} Event
 * @typedef {{ app: string, language: string, prefix: string, aliases: Record<string, string>,
 *   index: Map<string, number> }} Scope
 */

const SUFFIX = '/recognize';

/** The flemma a fact id names, after following aliases of older parses. @param {Scope} scope @param {string} id */
export function flemmaOf({ prefix, aliases }, id) {
  if (!id.startsWith(prefix) || !id.endsWith(SUFFIX)) return undefined;
  let flemma = id.slice(prefix.length, -SUFFIX.length);
  for (let hops = 0; hops < 8 && Object.hasOwn(aliases, flemma); hops++) flemma = aliases[flemma];
  return flemma;
}

/**
 * Replays the history of one language.
 * @param {Event[]} records
 * @param {Scope} scope
 */
export function replay(records, scope) {
  const activity = `tatoeba-reading/${scope.language}/`;
  /** @type {Map<number, Card>} */
  const cards = new Map();
  /** @type {Map<number, number>} sentence id → last time read */
  const seen = new Map();
  let sentences = 0;
  for (const event of learningEvents(records, { app: scope.app, activity })) {
    const sid = Number(event.origin.activity.split('/').at(-1));
    if (Number.isFinite(sid)) seen.set(sid, event.occurredAtMs);
    const date = new Date(event.occurredAtMs);
    for (const target of event.targets) {
      if (target.kind === 'skill') sentences += 1;
      if (target.kind !== 'fact') continue;
      const flemma = flemmaOf(scope, target.id);
      const index = flemma === undefined ? undefined : scope.index.get(flemma);
      if (index !== undefined) review(cards, index, date, /** @type {number} */ (event.score));
    }
  }
  return { cards, seen, sentences };
}

export class Model {
  /**
   * @param {ReturnType<typeof replay>} progress
   * @param {number[]} ranks rank per flemma index
   * @param {number} known placement: about how many of the most frequent words the learner knows
   */
  constructor(progress, ranks, known) {
    this.cards = progress.cards;
    this.seen = progress.seen;
    this.sentences = progress.sentences;
    this.ranks = ranks;
    this.known = known;
  }

  /** @param {number} index */
  prior(index) {
    const width = Math.max(this.known * 0.15, 20);
    return 1 / (1 + Math.exp((this.ranks[index] - this.known) / width));
  }

  /** @param {number} index @param {Date} now */
  p(index, now) {
    const card = this.cards.get(index);
    return card ? retrievability(card, now) : this.prior(index);
  }

  /** @param {number} index @param {Date} now */
  due(index, now) {
    return isDue(this.cards.get(index), now);
  }

  /** The highest rank the learner is working on: the placement or the rarest tracked word. */
  frontier() {
    let rank = this.known;
    for (const index of this.cards.keys()) rank = Math.max(rank, this.ranks[index]);
    return rank;
  }
}
