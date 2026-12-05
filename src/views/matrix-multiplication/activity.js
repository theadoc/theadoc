import { observe, progress, state } from 'theadoc';
import { EXAMPLE, FIRST_LEVEL, MILESTONES, grade, nextField, nextLevel, randomPair } from './exercise.mjs';
import { sounds } from './sounds.js';

/**
 * @typedef {import('./exercise.mjs').Pair} Pair
 * @typedef {import('./exercise.mjs').Matrix} Matrix
 * @typedef {import('./exercise.mjs').Level} Level
 */

/** Tutorial steps: welcome, prerequisites, matching, first field, remaining fields, then practice. */
const PRACTICE = 6;
const GOOD = ['You got this', 'Wow!', 'Not bad', 'I am so proud of you <3', '<3', 'gj', 'leeets go', 'Impressive!'];
const BAD = [':(', 'Never give up!', 'Awww', 'Close!', 'Unlucky', 'Happens to the best of us…', 'Better luck next time', '…not over yet'];

/** @param {string} id */
const node = id => /** @type {HTMLElement} */ (document.getElementById(id));
const fieldsBar = /** @type {HTMLProgressElement} */ (node('fields'));
const board = node('board');
const matrices = node('matrices');
const banner = node('banner');
const message = node('message');
const streakNode = node('streak');
const sound = /** @type {HTMLInputElement} */ (node('sound'));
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

sound.checked = state.get('sound') ?? true;
sound.addEventListener('change', () => state.set('sound', sound.checked));
if (exercises > 0) skip.textContent = `Continue practising (exercise ${exercises + 1})`;

/** @param {keyof typeof sounds} name @param {number} [arg] */
function cue(name, arg = 0) {
  if (sound.checked) sounds[name](arg);
}

/** @template T @param {T[]} list */
const pick = list => list[Math.floor(Math.random() * list.length)];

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
  banner.hidden = fieldsBar.hidden = step < 5;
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
  streakNode.textContent = `Streak: ${streak}`;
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

/** @param {'good' | 'bad' | 'neutral'} valence */
function say(valence) {
  if (valence === 'good' && MILESTONES.includes(streak)) {
    message.textContent = 'New milestone!';
    cue('milestone', MILESTONES.indexOf(streak));
  } else if (valence === 'good') {
    message.textContent = Math.random() < 0.5 ? `You are working on exercise ${exercises + 1}` : pick(GOOD);
  } else {
    message.textContent = valence === 'bad' ? pick(BAD) : '…';
  }
}

/** @param {number} index */
function check(index) {
  const input = inputs[index];
  const result = grade(input.value, current.product.values[index]);
  input.classList.remove('wrong');
  if (result === 'pending') {
    say('neutral');
  } else if (result === 'wrong') {
    void input.offsetWidth; // restart the shake
    input.classList.add('wrong');
    missed[index] = true;
    streak = 0;
    cue('wrong');
    say('bad');
  } else {
    solved[index] = true;
    input.readOnly = true;
    input.classList.add('solved');
    streak++;
    if (solved.every(Boolean)) finish();
    else {
      if (!MILESTONES.includes(streak)) cue('field');
      if (step === 4) goTo(5);
      inputs[nextField(solved, index)]?.focus();
    }
    say('good');
  }
  render();
}

function finish() {
  const clean = missed.filter(missing => !missing).length;
  progress.append({
    rows: current.a.rows, inner: current.a.cols, cols: current.b.cols,
    fields: solved.length, missed: solved.length - clean, maxValue: level.maxValue,
  });
  observe({ score: clean / solved.length });
  exercises++;
  level = nextLevel(level);
  state.set('level', level);
  state.set('exercises', exercises);
  if (!MILESTONES.includes(streak)) cue('matrix');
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
