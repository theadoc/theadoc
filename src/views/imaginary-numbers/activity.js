import { historyReady, observe, progress, state } from 'theadoc';

/** @typedef {[re: number, im: number]} Complex */
/** @typedef {'i' | '-1' | '-i'} Op */
/**
 * @typedef {{
 *   nav: string, title: string, body: string, plane: boolean,
 *   ops?: Op[], start?: Complex, drag?: boolean, practice?: boolean,
 * }} Step
 */

const SVG = 'http://www.w3.org/2000/svg';
const CENTER = 220;
const UNIT = 44;
const RANGE = 4;
const MINUS = '−';

/** @type {Step[]} */
const steps = [
  {
    nav: '1',
    title: 'Times −1 is a half turn',
    plane: false,
    ops: ['-1'],
    start: [2, 0],
    body: `<p>Here is 2 on the number line, drawn as an arrow from zero.</p>
      <p>Multiplying by −1 sends a number to the other side of zero: 2 becomes −2, and −2 becomes 2 again.
      Picture it as the arrow making a half turn around zero.</p>`,
  },
  {
    nav: '2',
    title: 'Which number times itself is −1?',
    plane: false,
    ops: ['-1'],
    start: [2, 0],
    body: `<p>A positive number times itself is positive: 2 × 2 = 4.
      A negative number times itself is positive too: (−2) × (−2) = 4.
      In the picture, its two minus signs make two half turns, and two half turns bring the arrow back to where it started.</p>
      <p>So no number on the line gives −1 when multiplied by itself.
      Multiplying by such a number twice would have to make one half turn, so multiplying by it once would make half of that: a quarter turn.</p>
      <p>Watch the arrow in the middle of a half turn. It points straight up, away from the line, where there are no numbers yet.</p>`,
  },
  {
    nav: '3',
    title: 'Times i is a quarter turn',
    plane: true,
    ops: ['i', '-1'],
    start: [2, 0],
    body: `<p>Mathematicians take that direction seriously. They add a second number line through zero, at a right angle to the first,
      and call the number one step up from zero <b>i</b>.</p>
      <p>Multiplying by i turns the arrow a quarter turn counterclockwise: 2 becomes 2i, and one more quarter turn later it is −2.
      Two quarter turns make a half turn, the same as multiplying by −1. That is what i × i = −1 means.</p>`,
  },
  {
    nav: '4',
    title: 'Every number turns',
    plane: true,
    ops: ['i', '-i', '-1'],
    start: [2, 1],
    drag: true,
    body: `<p>The numbers now fill a whole plane. 2 + i means two steps right and one step up.
      Drag the point anywhere, then turn it.</p>
      <p>Multiplying by i turns any of these numbers a quarter turn around zero, and its distance from zero stays the same.
      Multiplying by −i turns a quarter the other way, and (−i) × (−i) is −1 as well.</p>
      <p class="aside">The numbers up the new line are called imaginary, an old name from a time when they seemed suspicious, as negative numbers once did.
      Together with the familiar numbers they make up the complex numbers, which add and multiply by the usual rules.
      One thing is lost: you can no longer say which of two of them is bigger.</p>`,
  },
  {
    nav: 'Practice',
    title: 'Where does it land?',
    plane: true,
    practice: true,
    body: '',
  },
];

const plane = /** @type {SVGSVGElement} */ (document.querySelector('#plane'));
const grid = /** @type {SVGGElement} */ (document.querySelector('#grid'));
const realAxis = /** @type {SVGGElement} */ (document.querySelector('#real-axis'));
const imaginaryAxis = /** @type {SVGGElement} */ (document.querySelector('#imaginary-axis'));
const trail = /** @type {SVGPathElement} */ (document.querySelector('#trail'));
const ghost = /** @type {SVGLineElement} */ (document.querySelector('#ghost'));
const arrow = /** @type {SVGLineElement} */ (document.querySelector('#arrow'));
const point = /** @type {SVGCircleElement} */ (document.querySelector('#point'));
const label = /** @type {SVGTextElement} */ (document.querySelector('#label'));
const guessHandle = /** @type {SVGGElement} */ (document.querySelector('#guess'));
const answerMark = /** @type {SVGCircleElement} */ (document.querySelector('#answer'));
const nav = /** @type {HTMLElement} */ (document.querySelector('#steps'));
const title = /** @type {HTMLHeadingElement} */ (document.querySelector('#title'));
const body = /** @type {HTMLDivElement} */ (document.querySelector('#body'));
const opsGroup = /** @type {HTMLDivElement} */ (document.querySelector('#ops'));
const caption = /** @type {HTMLParagraphElement} */ (document.querySelector('#caption'));
const practiceControls = /** @type {HTMLDivElement} */ (document.querySelector('#practice-controls'));
const check = /** @type {HTMLButtonElement} */ (document.querySelector('#check'));
const another = /** @type {HTMLButtonElement} */ (document.querySelector('#another'));
const tally = /** @type {HTMLParagraphElement} */ (document.querySelector('#tally'));
const back = /** @type {HTMLButtonElement} */ (document.querySelector('#back'));
const next = /** @type {HTMLButtonElement} */ (document.querySelector('#next'));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** Quarter turns counterclockwise for each multiplication. */
const quarters = /** @type {Record<Op, number>} */ ({ i: 1, '-1': 2, '-i': -1 });
const buttonLabels = /** @type {Record<Op, string>} */ ({ i: '× i', '-1': `× (${MINUS}1)`, '-i': `× (${MINUS}i)` });
const opNames = /** @type {Record<Op, string>} */ ({ i: 'i', '-1': `${MINUS}1`, '-i': `${MINUS}i` });

let stepIndex = 0;
/** @type {Complex} */
let z = [2, 0];
let animating = false;
/** @type {Op[]} */
let recent = [];
/** @type {{ start: Complex, ops: Op[], guess: Complex, checked: boolean } | undefined} */
let question;

// ---- numbers -------------------------------------------------------------

/** @param {number} value */
function real(value) {
  return value < 0 ? `${MINUS}${-value}` : String(value);
}

/** @param {number} value */
function imaginary(value) {
  if (value === 1) return 'i';
  if (value === -1) return `${MINUS}i`;
  return `${real(value)}i`;
}

/** @param {Complex} number */
function format([re, im]) {
  if (im === 0) return real(re);
  if (re === 0) return imaginary(im);
  return `${real(re)}\u00a0${im < 0 ? MINUS : '+'}\u00a0${imaginary(Math.abs(im))}`;
}

/** @param {Complex} number */
function factor(number) {
  return number[0] !== 0 && number[1] !== 0 ? `(${format(number)})` : format(number);
}

/**
 * Multiplying by i, −1 or −i: exact on whole numbers.
 * @param {Complex} number
 * @param {Op} op
 * @returns {Complex}
 */
function apply([re, im], op) {
  const result = op === 'i' ? [-im, re] : op === '-1' ? [-re, -im] : [im, -re];
  return /** @type {Complex} */ (result.map((value) => value + 0));
}

/** @param {number} turn quarter turns, any sign */
function describeTurn(turn) {
  return [
    'the turns cancel out, so it ends where it started',
    'the turns add up to a quarter turn counterclockwise',
    'the turns add up to a half turn',
    'the turns add up to a quarter turn clockwise',
  ][((turn % 4) + 4) % 4];
}

// ---- drawing -------------------------------------------------------------

/** @param {number} x @param {number} y @returns {[number, number]} */
function screen(x, y) {
  return [CENTER + x * UNIT, CENTER - y * UNIT];
}

/**
 * @param {string} name
 * @param {Record<string, string | number>} attributes
 * @param {Element} parent
 */
function element(name, attributes, parent) {
  const node = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  parent.append(node);
  return node;
}

function drawAxes() {
  const edge = RANGE + 0.6;
  for (let k = -RANGE; k <= RANGE; k++) {
    const [x] = screen(k, 0);
    const [, y] = screen(0, k);
    element('line', { x1: x, x2: x, y1: screen(0, edge)[1], y2: screen(0, -edge)[1] }, grid);
    element('line', { y1: y, y2: y, x1: screen(-edge, 0)[0], x2: screen(edge, 0)[0] }, grid);
  }
  element('line', { class: 'axis', x1: screen(-edge, 0)[0], x2: screen(edge, 0)[0], y1: CENTER, y2: CENTER }, realAxis);
  element('line', { class: 'axis', y1: screen(0, edge)[1], y2: screen(0, -edge)[1], x1: CENTER, x2: CENTER }, imaginaryAxis);
  for (let k = -RANGE; k <= RANGE; k++) {
    const [x] = screen(k, 0);
    element('line', { class: 'tick', x1: x, x2: x, y1: CENTER - 6, y2: CENTER + 6 }, realAxis);
    const text = element('text', { class: 'tick-label', x: k === 0 ? x - 7 : x, y: CENTER + 22, 'text-anchor': k === 0 ? 'end' : 'middle' }, realAxis);
    text.textContent = real(k);
    if (k === 0) continue;
    const [, y] = screen(0, k);
    element('line', { class: 'tick', y1: y, y2: y, x1: CENTER - 6, x2: CENTER + 6 }, imaginaryAxis);
    const tick = element('text', { class: 'tick-label', x: CENTER - 11, y: y + 4.5, 'text-anchor': 'end' }, imaginaryAxis);
    tick.textContent = imaginary(k);
  }
}

/**
 * @param {SVGLineElement} line
 * @param {number} x
 * @param {number} y
 */
function setArrow(line, x, y) {
  const [px, py] = screen(x, y);
  line.setAttribute('x2', String(px));
  line.setAttribute('y2', String(py));
  // A zero-length line would draw a stray arrowhead.
  line.style.visibility = Math.hypot(x, y) < 0.05 ? 'hidden' : '';
}

/** @param {number} x @param {number} y */
function placeTip(x, y) {
  setArrow(arrow, x, y);
  const [px, py] = screen(x, y);
  point.setAttribute('cx', String(px));
  point.setAttribute('cy', String(py));
}

function drawLabel() {
  const [re, im] = z;
  const length = Math.hypot(re, im);
  const [dx, dy] = length ? [re / length, im / length] : [0.6, 0.8];
  const [px, py] = screen(re, im);
  label.setAttribute('x', String(px + dx * 30));
  label.setAttribute('y', String(py - dy * 24));
  label.textContent = format(z);
}

function drawRest() {
  placeTip(...z);
  drawLabel();
  label.style.visibility = '';
}

function clearTrace() {
  trail.setAttribute('d', '');
  ghost.style.visibility = 'hidden';
}

/**
 * Turns the arrow from z by some quarter turns, tracing the arc.
 * @param {number} turn
 * @param {boolean} [extend] keep the trail and ghost of earlier turns
 */
function turnArrow(turn, extend = false) {
  const [re, im] = z;
  const radius = Math.hypot(re, im);
  const from = Math.atan2(im, re);
  const sweep = turn * Math.PI / 2;
  if (!extend) setArrow(ghost, re, im);
  const prefix = extend ? trail.getAttribute('d') ?? '' : '';
  label.style.visibility = 'hidden';
  /** @param {number} t */
  const arcTo = (t) => {
    const samples = Math.max(2, Math.ceil(48 * Math.abs(turn) * t));
    const points = Array.from({ length: samples + 1 }, (_, index) => {
      const angle = from + sweep * t * index / samples;
      return screen(radius * Math.cos(angle), radius * Math.sin(angle)).join(' ');
    });
    trail.setAttribute('d', `${prefix} M ${points.join(' L ')}`.trim());
    const angle = from + sweep * t;
    placeTip(radius * Math.cos(angle), radius * Math.sin(angle));
  };
  const duration = reducedMotion.matches || radius === 0 ? 0 : 420 * Math.abs(turn) + 300;
  return new Promise((resolve) => {
    const started = performance.now();
    /** @param {number} now */
    const frame = (now) => {
      const linear = duration ? Math.min(1, (now - started) / duration) : 1;
      arcTo(linear < 0.5 ? 2 * linear * linear : 1 - (-2 * linear + 2) ** 2 / 2);
      if (linear < 1) requestAnimationFrame(frame);
      else resolve(undefined);
    };
    requestAnimationFrame(frame);
  });
}

// ---- explore -------------------------------------------------------------

/** @param {Op} op */
async function multiply(op) {
  if (animating) return;
  animating = true;
  setOpsDisabled(true);
  const before = z;
  const after = apply(z, op);
  await turnArrow(quarters[op]);
  z = after;
  drawRest();
  ghost.style.visibility = '';
  recent = [...recent, op].slice(-2);
  const turn = { i: 'a quarter turn counterclockwise', '-1': 'a half turn', '-i': 'a quarter turn clockwise' }[op];
  let text = `${factor(before)} × ${op === 'i' ? 'i' : `(${opNames[op]})`} = ${format(after)}: ${turn}.`;
  if (recent.length === 2 && recent[0] === recent[1]) {
    if (op === 'i' || op === '-i') text += ` Two quarter turns make a half turn, the same as × (${MINUS}1).`;
    else text += ' Two half turns bring it back.';
    recent = [];
  }
  caption.textContent = text;
  animating = false;
  setOpsDisabled(false);
  observe({ effort: 0.3 });
}

/** @param {boolean} disabled */
function setOpsDisabled(disabled) {
  for (const button of opsGroup.querySelectorAll('button')) button.disabled = disabled;
}

// ---- practice ------------------------------------------------------------

/** @param {number} max */
function randomInt(max) {
  return Math.floor(Math.random() * (2 * max + 1)) - max;
}

function newQuestion() {
  /** @type {Complex} */
  let start;
  do start = [randomInt(3), randomInt(3)];
  while ((start[0] === 0 && start[1] === 0) || (question && format(start) === format(question.start)));
  /** @type {Op[]} */
  let ops;
  do {
    const choices = /** @type {Op[]} */ (['i', 'i', '-1', '-i']);
    ops = Array.from({ length: 1 + Math.floor(Math.random() * 3) }, () => choices[Math.floor(Math.random() * choices.length)]);
  } while (ops.reduce((sum, op) => sum + quarters[op], 0) % 4 === 0 && Math.random() < 0.75);
  question = { start, ops, guess: start, checked: false };
  z = start;
  clearTrace();
  drawRest();
  placeGuess();
  answerMark.toggleAttribute('hidden', true);
  guessHandle.toggleAttribute('hidden', false);
  check.disabled = false;
  check.hidden = false;
  another.hidden = true;
  const instructions = ops.map((op, index) => `${index === 0 ? 'Multiply by' : 'then by'} ${opNames[op]}`).join(', ');
  body.innerHTML = `<p>Start at <b>${format(start)}</b>. ${instructions}.</p>
    <p>Where does it land? Drag the orange point there, or click the spot, then press Check.</p>`;
  caption.textContent = '';
}

function placeGuess() {
  if (!question) return;
  const [px, py] = screen(...question.guess);
  guessHandle.setAttribute('transform', `translate(${px} ${py})`);
  guessHandle.setAttribute('aria-valuetext', format(question.guess));
}

/** @param {Complex} guess */
function moveGuess(guess) {
  if (!question || question.checked) return;
  question.guess = guess;
  placeGuess();
}

async function checkGuess() {
  if (!question || question.checked || animating) return;
  question.checked = true;
  animating = true;
  check.disabled = true;
  const { start, ops, guess } = question;
  const path = [start];
  for (const [index, op] of ops.entries()) {
    await turnArrow(quarters[op], index > 0);
    z = apply(z, op);
    path.push(z);
    drawRest();
  }
  animating = false;
  const correct = format(guess) === format(z);
  const [ax, ay] = screen(...z);
  answerMark.setAttribute('cx', String(ax));
  answerMark.setAttribute('cy', String(ay));
  answerMark.toggleAttribute('hidden', false);
  const chain = path.map(format).join(' → ');
  const turn = describeTurn(ops.reduce((sum, op) => sum + quarters[op], 0));
  caption.innerHTML = correct
    ? `<span class="right">Right.</span> ${chain}: ${turn}.`
    : `<span class="wrong">It lands on ${format(z)}.</span> ${chain}: ${turn}.`;
  progress.append({ start, ops, guess, answer: z, correct });
  observe({ score: correct ? 1 : 0 });
  check.hidden = true;
  another.hidden = false;
  another.focus();
  showTally();
}

function showTally() {
  const answers = progress.read().filter((entry) => typeof entry.data?.correct === 'boolean');
  const right = answers.filter((entry) => entry.data.correct).length;
  tally.textContent = answers.length ? `${right} of ${answers.length} right so far` : '';
}

// ---- pointer and keyboard ------------------------------------------------

/** @param {PointerEvent} event @returns {Complex | undefined} */
function gridPoint(event) {
  const matrix = plane.getScreenCTM();
  if (!matrix) return undefined;
  const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  const clamp = (/** @type {number} */ value) => Math.max(-RANGE, Math.min(RANGE, Math.round(value))) + 0;
  return [clamp((x - CENTER) / UNIT), clamp((CENTER - y) / UNIT)];
}

/** @type {number | undefined} */
let dragging;

/** @param {Complex} target */
function dragTo(target) {
  if (steps[stepIndex].practice) {
    moveGuess(target);
    return;
  }
  if (format(target) === format(z)) return;
  z = target;
  clearTrace();
  drawRest();
  recent = [];
  caption.textContent = `This is ${format(z)}.`;
  observe({ effort: 0.3 });
}

plane.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || animating) return;
  const step = steps[stepIndex];
  const onPoint = event.target === point;
  if (!(step.practice && question && !question.checked) && !(step.drag && onPoint)) return;
  const target = gridPoint(event);
  if (!target) return;
  event.preventDefault();
  plane.setPointerCapture(event.pointerId);
  dragging = event.pointerId;
  dragTo(target);
});
plane.addEventListener('pointermove', (event) => {
  if (dragging !== event.pointerId || animating) return;
  const target = gridPoint(event);
  if (target) dragTo(target);
});
plane.addEventListener('lostpointercapture', () => { dragging = undefined; });

/** @type {Partial<Record<string, Complex>>} */
const keySteps = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };

/**
 * @param {KeyboardEvent} event
 * @param {Complex} from
 */
function keyTarget(event, from) {
  const offset = keySteps[event.key];
  if (!offset) return undefined;
  event.preventDefault();
  /** @type {Complex} */
  const target = [from[0] + offset[0], from[1] + offset[1]];
  return target.every((value) => Math.abs(value) <= RANGE) ? target : undefined;
}

point.addEventListener('keydown', (event) => {
  if (!steps[stepIndex].drag || animating) return;
  const target = keyTarget(event, z);
  if (target) dragTo(target);
});
guessHandle.addEventListener('keydown', (event) => {
  if (!question || question.checked) return;
  if (event.key === 'Enter') {
    checkGuess();
    return;
  }
  const target = keyTarget(event, question.guess);
  if (target) moveGuess(target);
});

// ---- steps ---------------------------------------------------------------

const navButtons = steps.map((step, index) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = step.nav;
  button.setAttribute('aria-label', step.practice ? 'Practice' : `Step ${step.nav}: ${step.title}`);
  button.addEventListener('click', () => show(index));
  nav.append(button);
  return button;
});

/** @param {number} index */
function show(index) {
  if (animating) return;
  stepIndex = index;
  state.set('step', index);
  const step = steps[index];
  navButtons.forEach((button, i) => {
    if (i === index) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
  });
  title.textContent = step.title;
  body.innerHTML = step.body;
  caption.textContent = '';
  grid.style.display = step.plane ? '' : 'none';
  imaginaryAxis.style.display = step.plane ? '' : 'none';
  opsGroup.replaceChildren(...(step.ops ?? []).map((op) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'op';
    button.textContent = buttonLabels[op];
    button.addEventListener('click', () => multiply(op));
    return button;
  }));
  point.classList.toggle('draggable', Boolean(step.drag));
  if (step.drag) {
    point.setAttribute('tabindex', '0');
    point.setAttribute('role', 'slider');
    point.setAttribute('aria-label', 'The number. Use the arrow keys to move it.');
  } else {
    point.removeAttribute('tabindex');
    point.removeAttribute('role');
    point.removeAttribute('aria-label');
  }
  practiceControls.hidden = !step.practice;
  guessHandle.toggleAttribute('hidden', true);
  answerMark.toggleAttribute('hidden', true);
  recent = [];
  back.disabled = index === 0;
  next.disabled = index === steps.length - 1;
  if (step.practice) {
    question = undefined;
    newQuestion();
    showTally();
  } else {
    z = step.start ?? z;
    clearTrace();
    drawRest();
  }
}

back.addEventListener('click', () => show(Math.max(0, stepIndex - 1)));
next.addEventListener('click', () => show(Math.min(steps.length - 1, stepIndex + 1)));
check.addEventListener('click', checkGuess);
another.addEventListener('click', () => {
  if (!animating) newQuestion();
});

drawAxes();
historyReady().then(() => {
  const saved = state.get('step');
  show(Number.isInteger(saved) && saved >= 0 && saved < steps.length ? saved : 0);
});
