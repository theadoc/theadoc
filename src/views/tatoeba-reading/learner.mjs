import { isDue, retrievability, review } from 'theadoc/srs';

/**
 * The learner model: one FSRS card per flemma, rebuilt from the event history.
 * The probability that the learner knows a flemma is the card's retrievability,
 * or, for a flemma never seen, a prior from its frequency rank around the
 * placement level K: rank K is a coin flip.
 *
 * @typedef {import('theadoc/srs').Card} Card
 * @typedef {import('theadoc').ProgressEntry} Event
 * @typedef {{ language: string, aliases: Record<string, string>,
 *   index: Map<string, number> }} Scope
 */

/** @param {Pick<Scope, 'aliases'>} scope @param {string} flemma */
export function resolveFlemma({ aliases }, flemma) {
  for (let hops = 0; hops < 8 && Object.hasOwn(aliases, flemma); hops++) flemma = aliases[flemma];
  return flemma;
}

/**
 * Replays the history of one language.
 * @param {Event[]} records
 * @param {Scope} scope
 */
export function replay(records, scope) {
  /** @type {Map<number, Card>} */
  const cards = new Map();
  /** @type {Map<number, number>} sentence id → last time read */
  const seen = new Map();
  let sentences = 0;
  for (const { at, data } of records) {
    if (data.language !== scope.language) continue;
    seen.set(data.sid, at);
    sentences += 1;
    const date = new Date(at);
    for (const { word, score } of data.words) {
      const index = scope.index.get(resolveFlemma(scope, word));
      if (index !== undefined) review(cards, index, date, score);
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
