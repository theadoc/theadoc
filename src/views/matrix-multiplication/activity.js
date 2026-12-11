import { learn, state } from 'theadoc';
import { EXAMPLE, FIRST_LEVEL, grade, nextField, nextLevel, randomPair } from './exercise.mjs';

/**
 * @typedef {import('./exercise.mjs').Pair} Pair
 * @typedef {import('./exercise.mjs').Matrix} Matrix
 * @typedef {import('./exercise.mjs').Level} Level
 */

/** Tutorial steps: welcome, prerequisites, matching, first field, remaining fields, then practice. */
const PRACTICE = 6;

/** @param {string} id */
const node = id => /** @type {HTMLElement} */ (document.getElementById(id));
const fieldsBar = /** @type {HTMLProgressElement} */ (node('fields'));
const board = node('board');
const matrices = node('matrices');
const tally = node('tally');
const skip = node('skip');
const match = node('match');
const unmatch = node('unmatch');
const toStep4 = /** @type {HTMLElement} */ (document.querySelector('[data-step="3"] [data-go="4"]'));

let step = 1;
/** @type {Level} */
let level = state.get('level') ?? { ...FIRST_LEVEL };
let exercises = Number(state.get('exercises') ?? 0);
let streak = 0;
/** True while a finished matrix shows before the next one. */
let busy = false;
let current = EXAMPLE;
/** @type {boolean[]} */
let solved = [];
/** @type {boolean[]} */
let missed = [];
/** @type {HTMLInputElement[]} */
let inputs = [];

if (exercises > 0) skip.textContent = `Continue practising (exercise ${exercises + 1})`;

/** Runs a layout change as a view transition where the browser has one. @param {() => void} change */
function transition(change) {
  const doc = /** @type {Document & { startViewTransition?: (update: () => void) => unknown }} */ (document);
  if (doc.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) doc.startViewTransition(change);
  else change();
}

/** @param {boolean} matched */
function setLayout(matched) {
  transition(() => {
    matrices.className = matched ? 'matched' : 'linear';
    match.hidden = matched;
    unmatch.hidden = toStep4.hidden = !matched;
  });
}

/** @param {number} next */
function goTo(next) {
  step = next;
  for (const panel of document.querySelectorAll('[data-step]')) {
    /** @type {HTMLElement} */ (panel).hidden = Number(/** @type {HTMLElement} */ (panel).dataset.step) !== Math.min(step, PRACTICE);
  }
  board.hidden = step < 3;
  tally.hidden = fieldsBar.hidden = step < 5;
  render();
}

/** @param {HTMLElement} element @param {Matrix} matrix */
function grid(element, matrix) {
  element.style.gridTemplateColumns = `repeat(${matrix.cols}, auto)`;
}

/** The tutorial colours the first row of A and the first column of B term by term. @param {'a' | 'b'} which @param {number} index */
function term(which, index) {
  if (step !== 4) return '';
  const { cols } = current[which];
  const row = Math.floor(index / cols);
  const col = index % cols;
  if (which === 'a' && row === 0) return `term-${col}`;
  if (which === 'b' && col === 0) return `term-${row}`;
  return '';
}

function render() {
  for (const which of /** @type {const} */ (['a', 'b'])) {
    const element = node(which);
    grid(element, current[which]);
    element.replaceChildren(...current[which].values.map((value, index) => {
      const cell = document.createElement('span');
      cell.className = `cell ${term(which, index)}`;
      cell.role = 'cell';
      cell.textContent = String(value).replace('-', '−');
      return cell;
    }));
  }
  const product = node('product');
  grid(product, current.product);
  if (inputs.length !== current.product.values.length || !product.contains(inputs[0] ?? null)) {
    inputs = current.product.values.map((_, index) => {
      const input = document.createElement('input');
      input.type = 'text';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.placeholder = '?';
      input.setAttribute('aria-label', `Row ${Math.floor(index / current.product.cols) + 1}, column ${index % current.product.cols + 1}`);
      input.addEventListener('input', () => check(index));
      return input;
    });
    product.replaceChildren(...inputs);
  }
  inputs.forEach((input, index) => {
    input.disabled = busy || step < 4 || (step === 4 && index !== 0);
    input.classList.toggle('highlighted', step === 4 && index === 0);
  });
  fieldsBar.max = inputs.length;
  fieldsBar.value = solved.filter(Boolean).length;
  tally.textContent = `Exercise ${exercises + 1} · streak ${streak}`;
}

/** @param {Pair} pair */
function load(pair) {
  current = pair;
  solved = pair.product.values.map(() => false);
  missed = solved.slice();
  inputs = [];
  busy = false;
  render();
}

function practise() {
  if (step < PRACTICE) goTo(PRACTICE);
  setLayout(true);
  load(randomPair(level));
  inputs[0]?.focus();
}

/** @param {number} index */
function check(index) {
  const input = inputs[index];
  const result = grade(input.value, current.product.values[index]);
  input.classList.remove('wrong');
  if (result === 'wrong') {
    void input.offsetWidth; // restart the shake
    input.classList.add('wrong');
    missed[index] = true;
    streak = 0;
  } else if (result === 'correct') {
    solved[index] = true;
    input.readOnly = true;
    input.classList.add('solved');
    streak++;
    if (solved.every(Boolean)) finish();
    else {
      if (step === 4) goTo(5);
      inputs[nextField(solved, index)]?.focus();
    }
  }
  render();
}

function finish() {
  const misses = missed.filter(Boolean).length;
  // Every field right first time is good; a few slips are hard; more is again.
  const score = misses === 0 ? 1 : misses <= solved.length / 4 ? -1 : -2;
  learn({ score, data: {
    rows: current.a.rows, inner: current.a.cols, cols: current.b.cols,
    fields: solved.length, missed: misses, maxValue: level.maxValue,
  } });
  exercises++;
  level = nextLevel(level);
  state.set('level', level);
  state.set('exercises', exercises);
  busy = true;
  setTimeout(practise, 450);
}

for (const button of document.querySelectorAll('[data-go]')) {
  button.addEventListener('click', () => goTo(Number(/** @type {HTMLElement} */ (button).dataset.go)));
}
toStep4.addEventListener('click', () => inputs[0]?.focus());
match.addEventListener('click', () => setLayout(true));
unmatch.addEventListener('click', () => setLayout(false));
skip.addEventListener('click', practise);

load(EXAMPLE);
goTo(1);
