import { observe } from 'theadoc';

/** @typedef {[re: number, im: number]} Complex */
/** @typedef {'i' | '-1' | '-i'} Op */

const SVG = 'http://www.w3.org/2000/svg';
const CENTER = 220;
const UNIT = 44;
const RANGE = 4;
const MINUS = '−';

const plane = /** @type {SVGSVGElement} */ (document.querySelector('#plane'));
const grid = /** @type {SVGGElement} */ (document.querySelector('#grid'));
const realAxis = /** @type {SVGGElement} */ (document.querySelector('#real-axis'));
const imaginaryAxis = /** @type {SVGGElement} */ (document.querySelector('#imaginary-axis'));
const trail = /** @type {SVGPathElement} */ (document.querySelector('#trail'));
const ghost = /** @type {SVGLineElement} */ (document.querySelector('#ghost'));
const arrow = /** @type {SVGLineElement} */ (document.querySelector('#arrow'));
const point = /** @type {SVGCircleElement} */ (document.querySelector('#point'));
const label = /** @type {SVGTextElement} */ (document.querySelector('#label'));
const opButtons = /** @type {NodeListOf<HTMLButtonElement>} */ (document.querySelectorAll('#ops button'));
const caption = /** @type {HTMLParagraphElement} */ (document.querySelector('#caption'));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** Quarter turns counterclockwise for each multiplication. */
const quarters = /** @type {Record<Op, number>} */ ({ i: 1, '-1': 2, '-i': -1 });
const factors = /** @type {Record<Op, string>} */ ({ i: 'i', '-1': `(${MINUS}1)`, '-i': `(${MINUS}i)` });
const turns = /** @type {Record<Op, string>} */ ({
  i: 'a quarter turn counterclockwise',
  '-1': 'a half turn',
  '-i': 'a quarter turn clockwise',
});

/** @type {Complex} */
let z = [2, 0];
let animating = false;
/** @type {Op | undefined} */
let previous;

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
  return `${real(re)} ${im < 0 ? MINUS : '+'} ${imaginary(Math.abs(im))}`;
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

function drawRest() {
  const [re, im] = z;
  placeTip(re, im);
  const length = Math.hypot(re, im);
  const [dx, dy] = length ? [re / length, im / length] : [0.6, 0.8];
  const [px, py] = screen(re, im);
  label.setAttribute('x', String(px + dx * 30));
  label.setAttribute('y', String(py - dy * 24));
  label.textContent = format(z);
  label.style.visibility = '';
  point.setAttribute('aria-valuetext', format(z));
}

function clearTrace() {
  trail.setAttribute('d', '');
  ghost.style.visibility = 'hidden';
}

/**
 * Turns the arrow from z by some quarter turns, tracing the arc.
 * @param {number} turn
 */
function turnArrow(turn) {
  const [re, im] = z;
  const radius = Math.hypot(re, im);
  const from = Math.atan2(im, re);
  const sweep = turn * Math.PI / 2;
  setArrow(ghost, re, im);
  label.style.visibility = 'hidden';
  /** @param {number} t */
  const arcTo = (t) => {
    const samples = Math.max(2, Math.ceil(48 * Math.abs(turn) * t));
    const points = Array.from({ length: samples + 1 }, (_, index) => {
      const angle = from + sweep * t * index / samples;
      return screen(radius * Math.cos(angle), radius * Math.sin(angle)).join(' ');
    });
    trail.setAttribute('d', `M ${points.join(' L ')}`);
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

// ---- multiplying ---------------------------------------------------------

/** @param {Op} op */
async function multiply(op) {
  if (animating) return;
  animating = true;
  for (const button of opButtons) button.disabled = true;
  const before = z;
  const after = apply(z, op);
  await turnArrow(quarters[op]);
  z = after;
  drawRest();
  let text = `${factor(before)} × ${factors[op]} = ${format(after)}: ${turns[op]}.`;
  if (previous === op) {
    text += op === '-1'
      ? ' Two half turns bring it back.'
      : ` Two quarter turns make a half turn, the same as × (${MINUS}1).`;
    previous = undefined;
  } else {
    previous = op;
  }
  caption.textContent = text;
  animating = false;
  for (const button of opButtons) button.disabled = false;
  observe({ effort: 0.3 });
}

for (const button of opButtons) {
  button.addEventListener('click', () => multiply(/** @type {Op} */ (button.dataset.op)));
}

// ---- dragging ------------------------------------------------------------

/** @param {Complex} target */
function moveTo(target) {
  if (animating || format(target) === format(z)) return;
  z = target;
  previous = undefined;
  clearTrace();
  drawRest();
  caption.textContent = `This is ${format(z)}.`;
  observe({ effort: 0.3 });
}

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

point.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || animating) return;
  event.preventDefault();
  point.setPointerCapture(event.pointerId);
  dragging = event.pointerId;
});
point.addEventListener('pointermove', (event) => {
  if (dragging !== event.pointerId) return;
  const target = gridPoint(event);
  if (target) moveTo(target);
});
point.addEventListener('lostpointercapture', () => { dragging = undefined; });

/** @type {Partial<Record<string, Complex>>} */
const keySteps = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
point.addEventListener('keydown', (event) => {
  const offset = keySteps[event.key];
  if (!offset) return;
  event.preventDefault();
  /** @type {Complex} */
  const target = [z[0] + offset[0], z[1] + offset[1]];
  if (target.every((value) => Math.abs(value) <= RANGE)) moveTo(target);
});

drawAxes();
drawRest();
clearTrace();
