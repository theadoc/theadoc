import { observe, state } from 'theadoc';
import {
  COLORS, LOW, SPAN, TOP, TRUE_B1, analyse, cups, extra, intercept, minimum, offsets, sample, store,
} from './model.js';
import { createScene } from './scene.js';
import { createSpread } from './spread.js';

/** @typedef {'students' | 'fit' | 'eigen' | 'tilt' | 'bowl' | 'survey'} Tab */

/** One idea per tab, in order. `stage` is what fills the left side. */
const TABS = /** @type {Record<Tab, { heading: string, lead: string, stage: 'data' | 'bowl' | 'spread', arrows?: boolean }>} */ ({
  students: {
    heading: 'Exam scores, hours and coffee',
    lead: 'Each dot is a student: hours studied and cups of coffee on the floor, exam score as height. Only studying raises the score, but students who study drink coffee. The blue plane is the best fit. Drag to turn.',
    stage: 'data',
  },
  fit: {
    heading: 'Who gets the credit?',
    lead: 'The plane is score = b₀ + b₁·hours + b₂·cups. Drag the dot to pick b₁ and b₂; each ring joins picks with equal error. At 0%, a whole line of picks fits best.',
    stage: 'data',
  },
  eigen: {
    heading: 'Eigenvectors: where the students spread',
    lead: 'The floor from above. Turn the blue arrow and watch the students’ shadows on it. The widest and the thinnest directions are the eigenvectors of G; the spread along each is its eigenvalue λ.',
    stage: 'spread',
  },
  tilt: {
    heading: 'Tilting along each eigenvector',
    lead: 'Tilt the plane along each arrow on the floor. Along the wide one the error shoots up. Along the thin one the plane barely moves past any student. How fast the error rises is λ.',
    stage: 'data',
    arrows: true,
  },
  bowl: {
    heading: 'The error bowl',
    lead: 'The error for every b₁ and b₂. Its slices along the eigenvectors are the tilt curves. A small λ makes a flat valley. Seen from above, the bowl is the ring plot.',
    stage: 'bowl',
  },
  survey: {
    heading: 'Survey 200 classes',
    lead: 'Each dot is the best fit for another class of 24 students. Where λ is small the fits scatter along the valley: the data cannot split the credit between hours and cups.',
    stage: 'bowl',
  },
});
const ORDER = /** @type {Tab[]} */ (Object.keys(TABS));
const REPEATS = 200;
const TILT = 1.5;

/** @param {string} id */
const el = id => /** @type {HTMLElement} */ (document.getElementById(id));
/** @param {string} id */
const svgEl = id => /** @type {SVGSVGElement} */ (/** @type {unknown} */ (el(id)));
const stage = el('stage');
const info = /** @type {HTMLInputElement} */ (el('info'));
const plot = svgEl('coefficients');
const handle = el('handle');
const tabButtons = /** @type {HTMLButtonElement[]} */ ([...document.querySelectorAll('#tabs button')]);
const sections = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('[data-tabs]')]);

/** @type {Tab} */
let tab = 'students';
/** Whether the coefficients stick to the best fit as the data change. */
let following = true;
/** Fresh classes for the survey, kept so the cloud moves smoothly with the slider. @type {import('./model.js').Sample[] | null} */
let repeats = null;

const unexplained = () => info.valueAsNumber / 100;
const played = () => observe({ effort: 0.3 });

// ── Ring plot ───────────────────────────────────────────────────────────────

/** The ring plot is a square from (PX, PY) of side SIDE. */
const PX = 34, PY = 8, SIDE = 210;
const K = SIDE / SPAN;
/** Rings of equal extra squared error, and the one whose axes the coloured lines mark. */
const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => 2 * k * k);
const AXIS_LEVEL = 32;
/** @param {number} b */
const sx = b => PX + (b - LOW) * K;
/** @param {number} b */
const sy = b => PY + SIDE - (b - LOW) * K;
/** @param {number} v */
const minus = v => `${v < 0 ? '−' : ''}${Math.abs(v)}`;

el('axes').innerHTML = [-1, 0, 1, 2].map(t =>
  `<path class="${t === 0 ? 'axis' : ''}" d="M${sx(t)} ${PY}v${SIDE}M${PX} ${sy(t)}h${SIDE}"/>` +
  `<text x="${sx(t)}" y="${PY + SIDE + 14}" text-anchor="middle">${minus(t)}</text>` +
  `<text x="${PX - 6}" y="${sy(t) + 4}" text-anchor="end">${minus(t)}</text>`,
).join('') + `<path d="M${PX} ${PY}h${SIDE}v${SIDE}h${-SIDE}z"/>`;
el('names').innerHTML = `<text class="name" x="${PX + SIDE}" y="${PY + SIDE + 29}" text-anchor="end">b₁ per hour</text>` +
  `<text class="name halo" x="${PX + 5}" y="${PY + 15}">b₂ per cup</text>`;
el('truth').setAttribute('transform', `translate(${sx(TRUE_B1)} ${sy(0)})`);

/** Half the length of a ring's axis, in pixels, capped so an endless valley still draws. @param {number} level @param {number} eigenvalue */
const radius = (level, eigenvalue) => Math.min(5000, Math.sqrt(level / Math.max(eigenvalue, 1e-12)) * K);

function drawPlot() {
  const { fit } = store;
  const [b1, b2] = fit.best;
  const degrees = (-Math.atan2(fit.axes[0][1], fit.axes[0][0]) * 180) / Math.PI;
  const at = `translate(${sx(b1)} ${sy(b2)}) rotate(${degrees})`;
  el('contours').innerHTML = LEVELS.slice().reverse().map(level =>
    `<ellipse rx="${radius(level, fit.eigen[0])}" ry="${radius(level, fit.eigen[1])}" transform="${at}"/>`,
  ).join('');
  // Each axis of a ring, in its eigenvector's colour: long where the students' spread is thin.
  el('spread-axes').innerHTML = tab === 'fit' ? '' : fit.eigen.map((eigenvalue, i) => {
    const r = radius(AXIS_LEVEL, eigenvalue);
    return `<line x1="${i ? 0 : -r}" y1="${i ? -r : 0}" x2="${i ? 0 : r}" y2="${i ? r : 0}" stroke="${COLORS[i]}" transform="${at}"/>`;
  }).join('');
  el('best').setAttribute('cx', String(sx(b1)));
  el('best').setAttribute('cy', String(sy(b2)));
  drawRepeats();
}

/** Best fits for many fresh classes: dots, or, when cups copy hours exactly, each class's whole valley of best fits. */
function drawRepeats() {
  const shown = tab === 'survey' && repeats;
  el('truth').toggleAttribute('hidden', !shown);
  el('repeats').innerHTML = '';
  el('valleys').innerHTML = '';
  if (!shown) return;
  const fits = shown.map(other => analyse(other.x1, cups(other, unexplained()), other.y));
  if (fits[0].flat) {
    el('valleys').innerHTML = fits.map(({ best, axes }) => {
      const [u, v] = axes[1];
      return `<line x1="${sx(best[0] - 9 * u)}" y1="${sy(best[1] - 9 * v)}" x2="${sx(best[0] + 9 * u)}" y2="${sy(best[1] + 9 * v)}"/>`;
    }).join('');
  } else {
    el('repeats').innerHTML = fits.map(({ best }) => `<circle cx="${sx(best[0])}" cy="${sy(best[1])}" r="2"/>`).join('');
  }
}

/** @param {PointerEvent} event */
function pick(event) {
  const matrix = plot.getScreenCTM();
  if (!matrix) return;
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  const clamp = (/** @type {number} */ v) => Math.min(LOW + SPAN, Math.max(LOW, v));
  choose(clamp(LOW + (point.x - PX) / K), clamp(LOW + (PY + SIDE - point.y) / K));
}
plot.addEventListener('pointerdown', event => {
  plot.setPointerCapture(event.pointerId);
  handle.focus();
  pick(event);
});
plot.addEventListener('pointermove', event => { if (plot.hasPointerCapture(event.pointerId)) pick(event); });
handle.addEventListener('keydown', event => {
  const step = event.shiftKey ? 0.25 : 0.05;
  /** @type {Record<string, [number, number]>} */
  const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
  const move = moves[event.key];
  if (!move) return;
  event.preventDefault();
  choose(store.coefficients[0] + move[0], store.coefficients[1] + move[1]);
});

// ── Tilt charts: the error along each eigenvector, a slice through the bowl ─

/** @param {number} t */
const tx = t => 70 + (t / TILT) * 62;
/** @param {number} e */
const ty = e => 78 - (e / TOP) * 70;

const tilts = ['tilt-wide', 'tilt-thin'].map((id, index) => {
  const svg = svgEl(id);
  /** @type {SVGPathElement} */ (svg.querySelector('.base')).setAttribute('d', 'M6 78H134M70 78v-72');
  const curve = /** @type {SVGPathElement} */ (svg.querySelector('.curve'));
  const dot = /** @type {SVGCircleElement} */ (svg.querySelector('circle'));
  /** @param {number} t */
  const tiltTo = t => {
    const { fit } = store;
    const steps = offsets();
    steps[index] = Math.max(-TILT, Math.min(TILT, t));
    const [v, w] = fit.axes;
    choose(fit.best[0] + steps[0] * v[0] + steps[1] * w[0], fit.best[1] + steps[0] * v[1] + steps[1] * w[1]);
  };
  /** @param {PointerEvent} event */
  const pickTilt = event => {
    const matrix = svg.getScreenCTM();
    if (matrix) tiltTo(((new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()).x - 70) / 62) * TILT);
  };
  svg.addEventListener('pointerdown', event => { svg.setPointerCapture(event.pointerId); dot.focus(); pickTilt(event); });
  svg.addEventListener('pointermove', event => { if (svg.hasPointerCapture(event.pointerId)) pickTilt(event); });
  dot.addEventListener('keydown', event => {
    const step = { ArrowLeft: -0.05, ArrowDown: -0.05, ArrowRight: 0.05, ArrowUp: 0.05 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    tiltTo(offsets()[index] + step * (event.shiftKey ? 5 : 1));
  });
  return {
    draw() {
      const eigenvalue = store.fit.eigen[index];
      // Stop where the parabola leaves the chart at the top.
      const reach = Math.min(TILT, Math.sqrt((TOP * 1.08) / Math.max(eigenvalue, 1e-12)));
      const points = [];
      for (let k = -60; k <= 60; k++) points.push(`${tx((k / 60) * reach).toFixed(1)} ${ty(eigenvalue * ((k / 60) * reach) ** 2).toFixed(1)}`);
      curve.setAttribute('d', `M${points.join('L')}`);
    },
    place() {
      const t = Math.max(-TILT, Math.min(TILT, offsets()[index]));
      dot.setAttribute('cx', String(tx(t)));
      dot.setAttribute('cy', String(ty(Math.min(store.fit.eigen[index] * t * t, TOP))));
      dot.setAttribute('aria-valuetext', t.toFixed(2));
    },
  };
});

// ── Stages ──────────────────────────────────────────────────────────────────

const scene = createScene(stage);
if (!scene) el('no-webgl').hidden = false;
const spread = createSpread({
  stage: svgEl('spread'),
  chart: svgEl('spread-chart'),
  matrix: el('matrix'),
  lambdas: el('lambdas'),
  showProduct: /** @type {HTMLInputElement} */ (el('show-product')),
  onTurn: played,
});

// ── Updates ─────────────────────────────────────────────────────────────────

/** @param {number} v */
const signed = v => `${v < 0 ? '−' : '+'} ${Math.abs(v).toFixed(2)}`;

function update() {
  if (following) store.coefficients = [...store.fit.best];
  const [b1, b2] = store.coefficients;
  handle.setAttribute('cx', String(sx(b1)));
  handle.setAttribute('cy', String(sy(b2)));
  handle.setAttribute('aria-valuetext', `b₁ ${b1.toFixed(2)}, b₂ ${b2.toFixed(2)}`);
  const b0 = intercept();
  el('equation').textContent = `score = ${b0 < 0 ? '−' : ''}${Math.abs(b0).toFixed(2)} ${signed(b1)}·hours ${signed(b2)}·cups`;
  const gap = extra(b1, b2);
  el('sse').textContent = (minimum() + gap).toFixed(2);
  el('gap').textContent = gap < 0.005 ? 'best fit' : `+${gap.toFixed(2)} above best`;
  for (const tilt of tilts) tilt.place();
  scene?.update();
}

function refit() {
  store.x2 = cups(store.data, unexplained());
  store.fit = analyse(store.data.x1, store.x2, store.data.y);
  const u = unexplained();
  el('info-value').textContent = `${Math.round(u * 100)}%`;
  el('info-note').textContent = u === 0 ? 'Exactly one cup per hour studied. Is it the coffee or the studying? The data cannot tell.'
    : u < 0.15 ? 'Coffee almost always comes with studying, so the data can barely tell them apart.'
      : 'Plenty of coffee without studying, and the other way round.';
  drawPlot();
  for (const tilt of tilts) tilt.draw();
  spread.refit();
  scene?.refit();
  update();
}

/** @param {number} b1 @param {number} b2 */
function choose(b1, b2) {
  following = false;
  store.coefficients = [b1, b2];
  update();
  played();
}

/** @param {Tab} next */
function showTab(next) {
  tab = next;
  state.set('tab', tab);
  const config = TABS[tab];
  const position = ORDER.indexOf(tab);
  el('step').textContent = `Step ${position + 1} of ${ORDER.length}`;
  el('heading').textContent = config.heading;
  el('lead').textContent = config.lead;
  for (const button of tabButtons) button.setAttribute('aria-selected', String(button.dataset.tab === tab));
  for (const section of sections) section.hidden = !(section.dataset.tabs ?? '').split(' ').includes(tab);
  /** @type {HTMLButtonElement} */ (el('prev')).disabled = position === 0;
  /** @type {HTMLButtonElement} */ (el('next')).disabled = position === ORDER.length - 1;
  // The first step shows the best fit; the survey needs its classes.
  if (tab === 'students') following = true;
  if (tab === 'survey' && !repeats) repeats = Array.from({ length: REPEATS }, sample);
  el('spread').toggleAttribute('hidden', config.stage !== 'spread');
  scene?.show(config.stage === 'spread' ? null : config.stage, { arrows: config.arrows });
  drawPlot();
  update();
}

/** @param {Tab} next */
const open = next => { showTab(next); played(); };
for (const button of tabButtons) button.addEventListener('click', () => open(/** @type {Tab} */ (button.dataset.tab)));
el('prev').addEventListener('click', () => open(ORDER[Math.max(0, ORDER.indexOf(tab) - 1)]));
el('next').addEventListener('click', () => open(ORDER[Math.min(ORDER.length - 1, ORDER.indexOf(tab) + 1)]));

info.addEventListener('input', () => {
  state.set('info', info.valueAsNumber);
  played();
  refit();
});
el('fit').addEventListener('click', () => { following = true; update(); });
el('new').addEventListener('click', () => { following = true; store.data = sample(); refit(); played(); });
el('survey').addEventListener('click', () => { repeats = Array.from({ length: REPEATS }, sample); drawRepeats(); played(); });

const savedInfo = state.get('info');
if (typeof savedInfo === 'number' && savedInfo >= 0 && savedInfo <= 100) info.value = String(savedInfo);
const savedTab = state.get('tab');
refit();
showTab(ORDER.includes(/** @type {Tab} */ (savedTab)) ? /** @type {Tab} */ (savedTab) : 'students');
