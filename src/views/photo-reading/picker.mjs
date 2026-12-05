// Chooses which photo to read next. Pure, so it can be tested on fixed histories.

/** @typedef {{ photo: string, text: string, words: string[] }} Sentence */
/** @typedef {{ language: string, photo: string, sentence: number, grade: number }} Reading */

/** Photos read within this many days are left out while others remain. */
export const RECENT_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;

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
 * When each photo was last read in this language, from the view's progress.
 * @param {{ at: string | number | Date, data: unknown }[]} entries @param {string} language
 */
export function lastRead(entries, language) {
  /** @type {Map<string, number>} */
  const result = new Map();
  for (const { at, data } of entries) {
    const reading = /** @type {Partial<Reading>} */ (data ?? {});
    if (reading.language !== language || typeof reading.photo !== 'string') continue;
    const time = new Date(at).getTime();
    if (Number.isFinite(time) && time > (result.get(reading.photo) ?? -Infinity)) result.set(reading.photo, time);
  }
  return result;
}

/**
 * How much each photo's words were struggled with elsewhere: the sum over its
 * distinct words of struggle, which maps a word to 0 (fine) … 1 (struggled).
 * @param {Sentence[]} sentences @param {Map<string, number>} struggle
 */
export function photoHints(sentences, struggle) {
  /** @type {Map<string, Set<string>>} */
  const words = new Map();
  for (const { photo, words: list } of sentences) {
    const set = words.get(photo) ?? new Set();
    for (const word of list) set.add(word);
    words.set(photo, set);
  }
  /** @type {Map<string, number>} */
  const result = new Map();
  for (const [photo, set] of words) {
    let sum = 0;
    for (const word of set) sum += struggle.get(word) ?? 0;
    if (sum > 0) result.set(photo, sum);
  }
  return result;
}

/**
 * The next photo: a weighted random choice among photos not read in the last
 * RECENT_DAYS, weighted 1 + hint; when all were read recently, the least
 * recently read one. The current photo is never picked again if there is another.
 * @param {string[]} photos @param {Map<string, number>} read @param {Map<string, number>} hints
 * @param {{ now?: number, current?: string, random?: () => number }} [options]
 */
export function pickPhoto(photos, read, hints, { now = Date.now(), current, random = Math.random } = {}) {
  const candidates = photos.length > 1 ? photos.filter(photo => photo !== current) : photos;
  if (!candidates.length) return undefined;
  const fresh = candidates.filter(photo => !(now - (read.get(photo) ?? -Infinity) < RECENT_DAYS * DAY));
  if (!fresh.length) {
    return candidates.reduce((best, photo) => (read.get(photo) ?? 0) < (read.get(best) ?? 0) ? photo : best);
  }
  const weights = fresh.map(photo => 1 + (hints.get(photo) ?? 0));
  let roll = random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < fresh.length; i++) {
    roll -= weights[i];
    if (roll < 0) return fresh[i];
  }
  return fresh[fresh.length - 1];
}
