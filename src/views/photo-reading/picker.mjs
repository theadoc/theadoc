// Chooses which sentence to read next. Pure, so it can be tested on fixed histories.

/** @typedef {{ photo: string, text: string, words: string[] }} Sentence */
/** @typedef {{ language: string, photo: string, sentence: number, grade: number }} Reading */
/** @typedef {{ photo: string, step: number }} Card a photo and the index of one of its sentences */

/** Sentences read within this many days are left out while others remain. */
export const RECENT_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;

/** @param {Card} card */
export const cardKey = ({ photo, step }) => `${photo}/${step}`;

/**
 * Sentence indexes per photo, in dataset order.
 * @param {Sentence[]} sentences
 */
export function byPhoto(sentences) {
  /** @type {Map<string, number[]>} */
  const result = new Map();
  sentences.forEach((sentence, index) => {
    result.set(sentence.photo, [...result.get(sentence.photo) ?? [], index]);
  });
  return result;
}

/**
 * When each sentence (by cardKey) was last read in this language, from the view's progress.
 * @param {{ at: string | number | Date, data: unknown }[]} entries @param {string} language
 */
export function lastRead(entries, language) {
  /** @type {Map<string, number>} */
  const result = new Map();
  for (const { at, data } of entries) {
    const reading = /** @type {Partial<Reading>} */ (data ?? {});
    if (reading.language !== language || typeof reading.photo !== 'string' || typeof reading.sentence !== 'number') continue;
    const key = cardKey({ photo: reading.photo, step: reading.sentence });
    const time = new Date(at).getTime();
    if (Number.isFinite(time) && time > (result.get(key) ?? -Infinity)) result.set(key, time);
  }
  return result;
}

/**
 * How much a sentence's words were struggled with elsewhere: the sum over its
 * distinct words of struggle, which maps a word to 0 (fine) … 1 (struggled).
 * @param {Sentence} sentence @param {Map<string, number>} struggle
 */
export function sentenceHint(sentence, struggle) {
  let sum = 0;
  for (const word of new Set(sentence.words)) sum += struggle.get(word) ?? 0;
  return sum;
}

/**
 * The next sentence, always on another photo than the current one when there
 * is another: a weighted random choice among sentences not read in the last
 * RECENT_DAYS, weighted 1 + hint; when all were read recently, the least
 * recently read one.
 * @param {Map<string, number[]>} photos sentence indexes per photo, from byPhoto
 * @param {Map<string, number>} read from lastRead
 * @param {(index: number) => number} hint
 * @param {{ now?: number, current?: string, random?: () => number }} [options] current is the current photo
 * @returns {Card | undefined}
 */
export function pickSentence(photos, read, hint, { now = Date.now(), current, random = Math.random } = {}) {
  /** @type {(Card & { index: number })[]} */
  const all = [];
  for (const [photo, indexes] of photos) indexes.forEach((index, step) => all.push({ photo, step, index }));
  const elsewhere = all.filter(card => card.photo !== current);
  const candidates = elsewhere.length ? elsewhere : all;
  if (!candidates.length) return undefined;
  const fresh = candidates.filter(card => !(now - (read.get(cardKey(card)) ?? -Infinity) < RECENT_DAYS * DAY));
  /** @param {Card & { index: number }} card */
  const plain = ({ photo, step }) => ({ photo, step });
  if (!fresh.length) {
    const age = (/** @type {Card} */ card) => read.get(cardKey(card)) ?? 0;
    return plain(candidates.reduce((best, card) => age(card) < age(best) ? card : best));
  }
  const weights = fresh.map(card => 1 + hint(card.index));
  let roll = random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < fresh.length; i++) {
    roll -= weights[i];
    if (roll < 0) return plain(fresh[i]);
  }
  return plain(fresh[fresh.length - 1]);
}
