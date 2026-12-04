import { isDue, rate, retrievability, review } from 'theadoc/srs';

/**
 * The learner model, rebuilt from the event history: one FSRS card per
 * flemma, and an estimate of the level K, about how many of the most frequent
 * flemmas the learner knows. The probability that the learner knows a flemma
 * is the card's retrievability or, for a flemma never seen, a prior from its
 * frequency rank around K: rank K is a coin flip.
 *
 * The reader only grades whole sentences: missed, partly, got it, or easy
 * (every word known). Each grade is evidence on K, through the expected
 * number of unknown words, and on the sentence's words, through which of them
 * most likely made the difference. Events store only that raw evidence, so
 * the inference here can change and every history is replayed through it.
 *
 * Older events carry a score per word, marked by hand; they review those
 * words directly and inform K word by word.
 *
 * @typedef {import('theadoc/srs').Card} Card
 * @typedef {import('theadoc').ProgressEntry} Event
 * @typedef {{ language: string, aliases: Record<string, string>,
 *   index: Map<string, number> }} Scope
 */

/** The chance of understanding a sentence with one unknown word from context. */
export const GUESS = 0.7;
/** Grades, worst first. */
export const MISSED = 0, PARTLY = 1, GOT = 2, EASY = 3;
/** Blame below this reviews a word as known, above AGAIN as unknown; between, no review. */
const GOOD = 0.2;
export const AGAIN = 0.6;
/** Levels considered, and how much older grades fade so that K can follow learning. */
const LEVELS = Array.from({ length: 241 }, (_, i) => i * 25);
const FADE = 0.98;

/** @param {Pick<Scope, 'aliases'>} scope @param {string} flemma */
export function resolveFlemma({ aliases }, flemma) {
  for (let hops = 0; hops < 8 && Object.hasOwn(aliases, flemma); hops++) flemma = aliases[flemma];
  return flemma;
}

/** The prior that a flemma of this rank is known at level K. @param {number} rank @param {number} known */
export function prior(rank, known) {
  return 1 / (1 + Math.exp((rank - known) / Math.max(known * 0.15, 20)));
}

/**
 * The distribution of the number of unknown words: [0, 1, 2, 3 or more].
 * @param {number[]} ps probabilities that each word is known
 */
export function counts(ps) {
  let d = [1, 0, 0, 0];
  for (const p of ps) d = [d[0] * p, d[1] * p + d[0] * (1 - p), d[2] * p + d[1] * (1 - p), d[3] + d[2] * (1 - p)];
  return d;
}

/** The likelihood of a grade, with a little room for a slip. @param {number[]} d @param {number} grade */
function likelihood(d, grade) {
  const levels = [d[3], (1 - GUESS) * d[1] + d[2], GUESS * d[1], d[0]];
  return 0.9 * levels[grade] + 0.1 / levels.length;
}

/**
 * The probability that each word was unknown, given the sentence's grade.
 * @param {number[]} ps probabilities that each word is known
 * @param {number} grade
 */
export function blame(ps, grade) {
  if (grade === EASY) return ps.map(() => 0);
  const total = likelihood(counts(ps), grade);
  return ps.map((p, k) => {
    const d = counts(ps.filter((_, j) => j !== k));
    return likelihood([0, d[0], d[1], d[2] + d[3]], grade) * (1 - p) / total;
  });
}

/** The median of a log posterior over LEVELS. @param {number[]} log */
function median(log) {
  const top = Math.max(...log);
  const weights = log.map(value => Math.exp(value - top));
  const half = weights.reduce((a, b) => a + b) / 2;
  let sum = 0;
  for (let i = 0; i < LEVELS.length; i++) if ((sum += weights[i]) >= half) return LEVELS[i];
  return LEVELS.at(-1) ?? 0;
}

/**
 * Replays the history of one language.
 * @param {Event[]} records
 * @param {Scope} scope
 * @param {number[]} ranks rank per flemma index
 */
export function replay(records, scope, ranks) {
  /** @type {Map<number, Card>} */
  const cards = new Map();
  /** @type {Map<number, number>} sentence id → last time read */
  const seen = new Map();
  let sentences = 0;
  let log = LEVELS.map(known => -Math.log(known + 100));
  let known = median(log);
  for (const { at, data } of records) {
    if (data.language !== scope.language) continue;
    seen.set(data.sid, at);
    sentences += 1;
    const date = new Date(at);
    if (typeof data.grade !== 'number') {
      // Hand-marked words: each new one is a direct observation of K.
      log = log.map(value => FADE * value);
      for (const { word, score } of data.words) {
        const index = scope.index.get(resolveFlemma(scope, word));
        if (index === undefined) continue;
        if (!cards.has(index)) {
          log = log.map((value, i) => value + Math.log(Math.max(1e-6, Math.abs(Number(score < 0.5) - prior(ranks[index], LEVELS[i])))));
        }
        review(cards, index, date, score);
      }
      known = median(log);
      continue;
    }
    const indexes = [...new Set(/** @type {string[]} */ (data.words)
      .map(word => scope.index.get(resolveFlemma(scope, word))).filter(index => index !== undefined))];
    const recalled = indexes.map(index => { const card = cards.get(index); return card && retrievability(card, date); });
    log = log.map((value, i) => FADE * value + Math.log(likelihood(counts(indexes.map((index, k) =>
      recalled[k] ?? prior(ranks[index], LEVELS[i]))), data.grade)));
    known = median(log);
    const ps = indexes.map((index, k) => recalled[k] ?? prior(ranks[index], known));
    blame(ps, data.grade).forEach((q, k) => {
      if (data.grade === EASY) rate(cards, indexes[k], date, 'easy');
      else if (q < GOOD) review(cards, indexes[k], date, 1);
      else if (q > AGAIN) review(cards, indexes[k], date, 0);
    });
  }
  return { cards, seen, sentences, known };
}

export class Model {
  /**
   * @param {ReturnType<typeof replay>} progress
   * @param {number[]} ranks rank per flemma index
   */
  constructor(progress, ranks) {
    this.cards = progress.cards;
    this.seen = progress.seen;
    this.sentences = progress.sentences;
    this.ranks = ranks;
    this.known = progress.known;
  }

  /** @param {number} index */
  prior(index) {
    return prior(this.ranks[index], this.known);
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

  /** The highest rank the learner is working on: the level or the rarest tracked word. */
  frontier() {
    let rank = this.known;
    for (const index of this.cards.keys()) rank = Math.max(rank, this.ranks[index]);
    return rank;
  }
}
