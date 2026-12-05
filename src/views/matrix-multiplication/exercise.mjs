/**
 * @typedef {{ rows: number, cols: number, values: number[] }} Matrix
 * @typedef {{ a: Matrix, b: Matrix, product: Matrix }} Pair
 * @typedef {{ maxSize: number, maxValue: number }} Level
 */

/** The tutorial's pair: [[1, 2], [3, 4]] × [[2, −1], [5, 0]]. */
export const EXAMPLE = pair(matrix(2, 2, [1, 2, 3, 4]), matrix(2, 2, [2, -1, 5, 0]));

export const FIRST_LEVEL = Object.freeze({ maxSize: 2, maxValue: 8 });

/** Streak lengths that count as milestones. */
export const MILESTONES = [4, 8, 12, 20];

/** @param {number} rows @param {number} cols @param {number[]} values @returns {Matrix} */
export function matrix(rows, cols, values) {
  return { rows, cols, values };
}

/** @param {Matrix} a @param {Matrix} b @returns {Pair} */
export function pair(a, b) {
  const values = [];
  for (let row = 0; row < a.rows; row++) {
    for (let col = 0; col < b.cols; col++) {
      let sum = 0;
      for (let k = 0; k < a.cols; k++) sum += a.values[row * a.cols + k] * b.values[k * b.cols + col];
      values.push(sum);
    }
  }
  return { a, b, product: matrix(a.rows, b.cols, values) };
}

/**
 * A random pair with each side between 1 and maxSize and values in a window
 * of maxValue integers around 0, shifted up by 3 as in the original mentor.
 * @param {Level} level @param {() => number} [random]
 */
export function randomPair({ maxSize, maxValue }, random = Math.random) {
  const side = () => Math.floor(random() * maxSize) + 1;
  const value = () => Math.floor(random() * maxValue) - Math.floor(maxValue / 2) + 3;
  const filled = (/** @type {number} */ rows, /** @type {number} */ cols) =>
    matrix(rows, cols, Array.from({ length: rows * cols }, value));
  const rows = side();
  const inner = side();
  const cols = side();
  return pair(filled(rows, inner), filled(inner, cols));
}

/** Values grow by one per finished matrix, sizes by one a quarter of the time. @param {Level} level */
export function nextLevel({ maxSize, maxValue }, random = Math.random) {
  return { maxSize: maxSize + (random() > 0.75 ? 1 : 0), maxValue: maxValue + 1 };
}

/**
 * Grades what is typed into one result field so far: `correct` when it is the
 * answer, `pending` while it could still become the answer, else `wrong`.
 * @param {string} typed @param {number} answer @returns {'correct' | 'pending' | 'wrong'}
 */
export function grade(typed, answer) {
  const text = typed.trim().replace(/^[−–]/, '-');
  if (text === String(answer)) return 'correct';
  return String(answer).startsWith(text) ? 'pending' : 'wrong';
}

/**
 * The next field to work on after `index` was solved: the following one if it is
 * still open, otherwise the first open one, or -1 when all are solved.
 * @param {boolean[]} solved @param {number} index
 */
export function nextField(solved, index) {
  if (index + 1 < solved.length && !solved[index + 1]) return index + 1;
  return solved.indexOf(false);
}
