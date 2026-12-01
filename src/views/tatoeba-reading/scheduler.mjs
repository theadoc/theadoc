/**
 * Picks the next sentence.
 *
 * i+1 mode: the pool is the sentences that contain a due flemma or one of the
 * next frontier flemmas (unseen, more likely unknown than known, lowest rank
 * first). Each candidate is scored for being understandable with about one new
 * word, for bringing due words back, and for being worth learning.
 *
 * Small-corpus mode, for languages with too few sentences for i+1: the whole
 * corpus in order of worth, preferring sentences with few unknown words and
 * sentences with due words.
 *
 * Two predictions are kept apart. "All words known" is the product of the
 * flemma probabilities. "Understood" also allows one unknown word, which a
 * reader can often guess from context. GUESS is a default until it is
 * calibrated from logged self-grades.
 *
 * @typedef {{ sid: number, text: string, owner: string, tokens: number[][], cheap: number, llm: number | null }} Sentence
 * @typedef {{ sentence: Sentence, pAllKnown: number, pUnderstood: number, nNew: number, nDue: number }} Choice
 */

export const TARGET = 0.8;
export const GUESS = 0.7;
const FRONTIER = 30;
const PER_FLEMMA = 400;
const RECENT_MS = 14 * 24 * 3600 * 1000;

/** Distinct flemma indexes of a sentence. @param {Sentence} sentence */
export const flemmasOf = sentence => [...new Set(sentence.tokens.map(token => token[2]))];

/** @param {number[]} ps */
export function predictions(ps) {
  const pAllKnown = ps.reduce((product, p) => product * p, 1);
  let exactlyOne = 0;
  for (let i = 0; i < ps.length; i++) {
    let product = 1 - ps[i];
    for (let j = 0; j < ps.length; j++) if (j !== i) product *= ps[j];
    exactlyOne += product;
  }
  return { pAllKnown, pUnderstood: pAllKnown + GUESS * exactlyOne };
}

/**
 * @param {import('./learner.mjs').Model} model
 * @param {Sentence[]} sentences
 * @param {Map<number, number[]>} byFlemma sentence positions per flemma index
 * @param {{ mode: string, now?: Date, random?: () => number, exclude?: Set<number>, practiced?: {tag: string, score: number}[] }} options
 * @returns {Choice | undefined}
 */
export function pick(model, sentences, byFlemma, { mode, now = new Date(), random = Math.random, exclude = new Set(), practiced = [] }) {
  const recent = (/** @type {number} */ sid) => exclude.has(sid)
    || now.getTime() - (model.seen.get(sid) ?? -Infinity) < RECENT_MS;
  const due = [...model.cards.keys()].filter(index => model.due(index, now));
  /** @type {Set<number>} */
  const pool = new Set();
  if (mode === 'small-corpus') {
    sentences.forEach((sentence, position) => { if (!recent(sentence.sid)) pool.add(position); });
  } else {
    const frontier = [...byFlemma.keys()].filter(index => !model.cards.has(index) && model.prior(index) < 0.5)
      .sort((a, b) => model.ranks[a] - model.ranks[b]).slice(0, FRONTIER);
    for (const index of [...due, ...frontier]) {
      for (const position of (byFlemma.get(index) ?? []).slice(0, PER_FLEMMA)) {
        if (!recent(sentences[position].sid)) pool.add(position);
      }
    }
    if (pool.size < 50) {
      const rest = sentences.map((_, position) => position).filter(position => !recent(sentences[position].sid));
      for (let k = 0; k < 500 && rest.length; k++) pool.add(rest.splice(Math.floor(random() * rest.length), 1)[0]);
    }
  }

  /** @type {Choice | undefined} */
  let best;
  let bestScore = -Infinity;
  const tokenizer = new Intl.Segmenter('vi', { granularity: 'word' });
  const tokens = (/** @type {string} */ value) => [...tokenizer.segment(value.normalize('NFC').toLowerCase())]
    .filter(part => part.isWordLike).map(part => part.segment).join(' ');
  const phrases = practiced.map(({ tag, score }) => ({ phrase: tokens(tag), score })).filter(({ phrase }) => phrase);
  for (const position of pool) {
    const sentence = sentences[position];
    const indexes = flemmasOf(sentence);
    const ps = indexes.map(index => model.p(index, now));
    const { pAllKnown, pUnderstood } = predictions(ps);
    const nNew = ps.filter(p => p < 0.5).length;
    const nDue = indexes.filter(index => model.due(index, now)).length;
    const worth = sentence.llm ?? sentence.cheap;
    const score = mode === 'small-corpus'
      ? worth * 2 - nNew * 0.5 + Math.min(nDue, 3) * 0.5 + pUnderstood
      : -Math.abs(pUnderstood - TARGET) * 4 - Math.max(0, nNew - 1) * 2 + (nNew === 1 ? 0.5 : 0)
        + Math.min(nDue, 3) * 0.3 + worth * 0.5;
    // A little noise keeps equal candidates from always resolving the same way.
    const text = phrases.length ? ' ' + tokens(sentence.text) + ' ' : '';
    const relevance = phrases.reduce((best, { phrase, score }) =>
      text.includes(' ' + phrase + ' ') ? Math.max(best, score) : best, 0);
    const noisy = score + relevance * 0.01 + random() * 1e-3;
    if (noisy > bestScore) {
      bestScore = noisy;
      best = { sentence, pAllKnown, pUnderstood, nNew, nDue };
    }
  }
  return best;
}
