import { observe, state } from 'theadoc';
import {
  BufferGeometry, CircleGeometry, Color, ConeGeometry, DirectionalLight, DoubleSide, Float32BufferAttribute,
  HemisphereLight, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, MeshLambertMaterial, OrthographicCamera,
  Plane, Scene, SphereGeometry, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';

/** @typedef {{ x1: number[], z: number[], y: number[] }} Sample */
/** @typedef {'data' | 'bowl'} View */

/** Half the side of the box the scene lives in: x₁, x₂ and y all run from −R to R. */
const R = 4;
const N = 24;
/** The points follow y = TRUE_B0 + TRUE_B1·x₁ + noise: x₂ never matters on its own. */
const TRUE_B0 = 0.4;
const TRUE_B1 = 0.7;
/** b₁ and b₂ run from LOW to LOW + SPAN in the coefficient plot and the error bowl. */
const LOW = -1.25;
const SPAN = 3.5;
const MID = LOW + SPAN / 2;
/** The coefficient plot is a square from (PX, PY) of side SIDE. */
const PX = 34;
const PY = 8;
const SIDE = 210;
const K = SIDE / SPAN;
/** Rings of equal extra squared error, and the one whose axes the coloured lines mark. */
const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => 2 * k * k);
const AXIS_LEVEL = 32;
/** Extra squared error at the top of the tilt charts, and of the error bowl. */
const TOP = 80;
const BOWL_TOP = 240;
/** Tilt charts: how far along each direction, either way. */
const TILT = 1.5;
const REPEATS = 200;
const WIDE = '#0c8599';
const THIN = '#c2255c';
const COLORS = [WIDE, THIN];
const CAPTIONS = {
  data: 'Each dot is a student: hours and cups on the floor, exam score up. Orange sticks are the errors. Drag to turn.',
  bowl: 'The squared error for every choice of b₁ (per hour) and b₂ (per cup). From above, this is the ring plot.',
};

/** @param {string} id */
const el = id => /** @type {HTMLElement} */ (document.getElementById(id));
const stage = el('stage');
const info = /** @type {HTMLInputElement} */ (el('info'));
const plot = /** @type {SVGSVGElement} */ (/** @type {unknown} */ (el('coefficients')));
const handle = el('handle');
const repeatButton = el('repeat');

// ── Data and fitting ────────────────────────────────────────────────────────

/** @param {number[]} values */
const mean = values => values.reduce((a, v) => a + v, 0) / values.length;
/** Roughly normal noise. */
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 2;

/**
 * x₁, an independent z scaled like x₁ (so r·x₁ + s·z with r² + s² = 1 has x₁'s spread and correlation r), and y.
 * @returns {Sample}
 */
function sample() {
  const x1 = Array.from({ length: N }, () => -3 + 6 * Math.random());
  const m1 = mean(x1);
  const c1 = x1.map(v => v - m1);
  const ss1 = c1.reduce((a, v) => a + v * v, 0);
  const raw = x1.map(() => gauss());
  const mr = mean(raw);
  const projection = raw.reduce((a, v, i) => a + (v - mr) * c1[i], 0) / ss1;
  const orthogonal = raw.map((v, i) => v - mr - projection * c1[i]);
  const scale = Math.sqrt(ss1 / orthogonal.reduce((a, v) => a + v * v, 0));
  return { x1, z: orthogonal.map(v => v * scale), y: x1.map(v => TRUE_B0 + TRUE_B1 * v + 0.75 * gauss()) };
}

/** Share of x₂'s variance that x₁ does not explain. */
const unexplained = () => info.valueAsNumber / 100;

/** @param {Sample} data */
function predictorX2({ x1, z }) {
  const r = Math.sqrt(1 - unexplained());
  const s = Math.sqrt(unexplained());
  return x1.map((v, i) => r * v + s * z[i]);
}

/**
 * The centered sums of squares G of x₁ and x₂, its eigenvalues and eigenvectors, and the least-squares b₁, b₂.
 * G's eigenvectors are the axes of the predictors' spread and of the error rings; an eigenvalue is the spread along
 * its axis and how steeply the error rises along it. A zero eigenvalue makes a whole line fit best: take its point
 * nearest (0, 0), as a pseudo-inverse does.
 * @param {number[]} x1 @param {number[]} x2 @param {number[]} y
 */
function analyse(x1, x2, y) {
  const m1 = mean(x1), m2 = mean(x2), my = mean(y);
  let a = 0, b = 0, d = 0, c1 = 0, c2 = 0;
  for (let i = 0; i < x1.length; i++) {
    const u = x1[i] - m1, v = x2[i] - m2, w = y[i] - my;
    a += u * u; b += u * v; d += v * v; c1 += u * w; c2 += v * w;
  }
  const half = (a + d) / 2;
  const root = Math.sqrt(((a - d) / 2) ** 2 + b * b);
  const eigen = [half + root, Math.max(0, half - root)];
  let v1 = Math.abs(b) > 1e-12 ? [eigen[0] - d, b] : a >= d ? [1, 0] : [0, 1];
  const length = Math.hypot(v1[0], v1[1]) * (v1[0] < 0 ? -1 : 1);
  v1 = [v1[0] / length, v1[1] / length];
  const axes = [v1, [-v1[1], v1[0]]];
  const flat = eigen[1] <= 1e-9 * eigen[0];
  let best = [0, 0];
  axes.forEach((v, i) => {
    if (i === 1 && flat) return;
    const k = (v[0] * c1 + v[1] * c2) / eigen[i];
    best = [best[0] + k * v[0], best[1] + k * v[1]];
  });
  return { means: [m1, m2, my], gram: [a, b, d], eigen, axes, best, flat };
}

let data = sample();
/** @type {number[]} */
let x2 = [];
/** @type {ReturnType<typeof analyse>} */
let fit;
/** Current b₁, b₂; b₀ always follows as the best intercept for them. */
let coefficients = [0, 0];
/** Whether the coefficients stick to the best fit as the data change. */
let following = true;
/** Fresh samples for "Repeat 200×", kept while it is on so the cloud moves smoothly with the slider. */
/** @type {Sample[] | null} */
let repeats = null;

const intercept = () => fit.means[2] - coefficients[0] * fit.means[0] - coefficients[1] * fit.means[1];

/** Squared error above the best fit at b₁, b₂. @param {number} b1 @param {number} b2 */
function extra(b1, b2) {
  const [a, b, d] = fit.gram;
  const u = b1 - fit.best[0], v = b2 - fit.best[1];
  return Math.max(0, a * u * u + 2 * b * u * v + d * v * v);
}

function minimum() {
  const [b1, b2] = fit.best;
  const b0 = fit.means[2] - b1 * fit.means[0] - b2 * fit.means[1];
  return data.y.reduce((sum, v, i) => sum + (v - b0 - b1 * data.x1[i] - b2 * x2[i]) ** 2, 0);
}

/** How far the coefficients sit from the best fit along each axis. */
const offsets = () => fit.axes.map(v => (coefficients[0] - fit.best[0]) * v[0] + (coefficients[1] - fit.best[1]) * v[1]);

// ── Coefficient plot ────────────────────────────────────────────────────────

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
  const [b1, b2] = fit.best;
  const degrees = (-Math.atan2(fit.axes[0][1], fit.axes[0][0]) * 180) / Math.PI;
  const at = `translate(${sx(b1)} ${sy(b2)}) rotate(${degrees})`;
  el('contours').innerHTML = LEVELS.slice().reverse().map(level =>
    `<ellipse rx="${radius(level, fit.eigen[0])}" ry="${radius(level, fit.eigen[1])}" transform="${at}"/>`,
  ).join('');
  // Each axis of a ring, in its direction's colour: long where the data's spread is thin.
  el('spread-axes').innerHTML = fit.eigen.map((eigenvalue, i) => {
    const r = radius(AXIS_LEVEL, eigenvalue);
    return `<line x1="${i ? 0 : -r}" y1="${i ? -r : 0}" x2="${i ? 0 : r}" y2="${i ? r : 0}" stroke="${COLORS[i]}" transform="${at}"/>`;
  }).join('');
  el('best').setAttribute('cx', String(sx(b1)));
  el('best').setAttribute('cy', String(sy(b2)));
  drawRepeats();
}

/** Best fits for many fresh samples: dots, or, when x₂ is an exact copy, each sample's whole valley of best fits. */
function drawRepeats() {
  el('truth').hidden = !repeats;
  el('repeats').innerHTML = '';
  el('valleys').innerHTML = '';
  if (!repeats) return;
  const fits = repeats.map(other => analyse(other.x1, predictorX2(other), other.y));
  if (fits[0].flat) {
    el('valleys').innerHTML = fits.map(({ best, axes }) => {
      const [u, v] = axes[1];
      return `<line x1="${sx(best[0] - 9 * u)}" y1="${sy(best[1] - 9 * v)}" x2="${sx(best[0] + 9 * u)}" y2="${sy(best[1] + 9 * v)}"/>`;
    }).join('');
  } else {
    el('repeats').innerHTML = fits.map(({ best }) => `<circle cx="${sx(best[0])}" cy="${sy(best[1])}" r="2"/>`).join('');
  }
}

// ── Tilt charts: the error along each direction, a slice through the bowl ──

/** @param {number} t */
const tx = t => 70 + (t / TILT) * 62;
/** @param {number} e */
const ty = e => 78 - (e / TOP) * 70;

const tilts = ['tilt-wide', 'tilt-thin'].map((id, index) => {
  const svg = /** @type {SVGSVGElement} */ (/** @type {unknown} */ (el(id)));
  /** @type {SVGPathElement} */ (svg.querySelector('.base')).setAttribute('d', `M6 78H134M70 78v-72`);
  const curve = /** @type {SVGPathElement} */ (svg.querySelector('.curve'));
  const dot = /** @type {SVGCircleElement} */ (svg.querySelector('circle'));
  /** @param {number} t */
  const tiltTo = t => {
    const steps = offsets();
    steps[index] = Math.max(-TILT, Math.min(TILT, t));
    const [v, w] = fit.axes;
    choose(fit.best[0] + steps[0] * v[0] + steps[1] * w[0], fit.best[1] + steps[0] * v[1] + steps[1] * w[1]);
  };
  /** @param {PointerEvent} event */
  const pick = event => {
    const matrix = svg.getScreenCTM();
    if (matrix) tiltTo(((new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()).x - 70) / 62) * TILT);
  };
  svg.addEventListener('pointerdown', event => { svg.setPointerCapture(event.pointerId); dot.focus(); pick(event); });
  svg.addEventListener('pointermove', event => { if (svg.hasPointerCapture(event.pointerId)) pick(event); });
  dot.addEventListener('keydown', event => {
    const step = { ArrowLeft: -0.05, ArrowDown: -0.05, ArrowRight: 0.05, ArrowUp: 0.05 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    tiltTo(offsets()[index] + step * (event.shiftKey ? 5 : 1));
  });
  return {
    draw() {
      // Stop where the parabola leaves the chart at the top.
      const reach = Math.min(TILT, Math.sqrt((TOP * 1.08) / Math.max(fit.eigen[index], 1e-12)));
      const points = [];
      for (let k = -60; k <= 60; k++) points.push(`${tx((k / 60) * reach).toFixed(1)} ${ty(fit.eigen[index] * ((k / 60) * reach) ** 2).toFixed(1)}`);
      curve.setAttribute('d', `M${points.join('L')}`);
    },
    place() {
      const t = Math.max(-TILT, Math.min(TILT, offsets()[index]));
      dot.setAttribute('cx', String(tx(t)));
      dot.setAttribute('cy', String(ty(Math.min(fit.eigen[index] * t * t, TOP))));
      dot.setAttribute('aria-valuetext', t.toFixed(2));
    },
  };
});

// ── Updates ─────────────────────────────────────────────────────────────────

/** @param {number} v */
const signed = v => `${v < 0 ? '−' : '+'} ${Math.abs(v).toFixed(2)}`;

/** Hooks the 3D scene fills in, when WebGL is there. */
const scene3d = { refit() {}, update() {} };

function update() {
  if (following) coefficients = [...fit.best];
  const [b1, b2] = coefficients;
  handle.setAttribute('cx', String(sx(b1)));
  handle.setAttribute('cy', String(sy(b2)));
  handle.setAttribute('aria-valuetext', `b₁ ${b1.toFixed(2)}, b₂ ${b2.toFixed(2)}`);
  const b0 = intercept();
  el('equation').textContent = `score = ${b0 < 0 ? '−' : ''}${Math.abs(b0).toFixed(2)} ${signed(b1)}·hours ${signed(b2)}·cups`;
  const gap = extra(b1, b2);
  el('sse').textContent = (minimum() + gap).toFixed(2);
  el('gap').textContent = gap < 0.005 ? 'best fit' : `+${gap.toFixed(2)} above best`;
  for (const tilt of tilts) tilt.place();
  scene3d.update();
}

function refit() {
  x2 = predictorX2(data);
  fit = analyse(data.x1, x2, data.y);
  const u = unexplained();
  el('info-value').textContent = `${Math.round(u * 100)}%`;
  el('info-note').textContent = u === 0 ? 'Exactly one cup per hour studied. Is it the coffee or the studying? The data cannot tell.'
    : u < 0.15 ? 'Coffee almost always comes with studying, so the data can barely tell them apart.'
      : 'Plenty of coffee without studying, and the other way round: only studying raises the score.';
  drawPlot();
  for (const tilt of tilts) tilt.draw();
  scene3d.refit();
  update();
}

/** @param {number} b1 @param {number} b2 */
function choose(b1, b2) {
  following = false;
  coefficients = [b1, b2];
  update();
  observe({ effort: 0.3 });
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
  choose(coefficients[0] + move[0], coefficients[1] + move[1]);
});

info.addEventListener('input', () => {
  state.set('info', info.valueAsNumber);
  observe({ effort: 0.3 });
  refit();
});
el('fit').addEventListener('click', () => { following = true; update(); });
el('new').addEventListener('click', () => { following = true; data = sample(); refit(); });
repeatButton.addEventListener('click', () => {
  repeats = repeats ? null : Array.from({ length: REPEATS }, sample);
  repeatButton.setAttribute('aria-pressed', String(Boolean(repeats)));
  drawRepeats();
  observe({ effort: 0.3 });
});

const saved = state.get('info');
if (typeof saved === 'number' && saved >= 0 && saved <= 100) info.value = String(saved);

/** @returns {boolean} */
function hasWebGL() {
  try { return Boolean(document.createElement('canvas').getContext('webgl2')); } catch { return false; }
}

if (hasWebGL()) buildScene();
else {
  el('no-webgl').hidden = false;
  el('views').hidden = true;
}
refit();

// ── 3D scene: the data, or the error bowl ───────────────────────────────────

function buildScene() {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.localClippingEnabled = true;
  renderer.domElement.setAttribute('role', 'img');
  stage.prepend(renderer.domElement);

  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.minZoom = 0.6;
  controls.maxZoom = 4;
  camera.position.set(0.55, 0.5, 1).normalize().multiplyScalar(60);
  camera.lookAt(0, 0, 0);
  controls.update();

  /** Keep the top and bottom of the box. */
  const clipping = [new Plane(new Vector3(0, -1, 0), R), new Plane(new Vector3(0, 1, 0), R)];
  /** @type {LineMaterial[]} */
  const fatMaterials = [];
  /** @param {string} color @param {number} width */
  const fatLine = (color, width) => {
    const material = new LineMaterial({ color: new Color(color).getHex(), linewidth: width });
    fatMaterials.push(material);
    const line = new Line2(new LineGeometry(), material);
    line.frustumCulled = false;
    return line;
  };
  /** @param {number[]} points @param {string} color @param {number} opacity */
  const segments = (points, color, opacity) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
    return new LineSegments(geometry, new LineBasicMaterial({ color, transparent: opacity < 1, opacity, clippingPlanes: clipping }));
  };
  /** @param {LineSegments} lines @param {number[]} points */
  const setSegments = (lines, points) => lines.geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
  /** A grid over the floor, with its zero lines darker. @param {Scene} scene @param {(a: number, b: number) => number[]} at */
  const floorGrid = (scene, at) => {
    const grid = [];
    for (let t = -R; t <= R; t++) grid.push(...at(t, -R), ...at(t, R), ...at(-R, t), ...at(R, t));
    scene.add(segments(grid, '#c3ccd8', 0.8));
  };

  /** @param {View} view */
  const makeLabels = view => {
    const renderer = new CSS2DRenderer();
    renderer.domElement.className = 'labels';
    renderer.domElement.hidden = view !== 'data';
    stage.append(renderer.domElement);
    return renderer;
  };
  /** @param {Scene} scene @param {string} text @param {number[]} position */
  const label = (scene, text, position) => {
    const element = document.createElement('div');
    element.className = 'axis-label';
    element.textContent = text;
    const object = new CSS2DObject(element);
    object.position.fromArray(position);
    scene.add(object);
  };

  // Data: x₁ runs along X, x₂ along −Z (away from the viewer), y up.
  const dataScene = new Scene();
  /** @param {number} a @param {number} b @param {number} c */
  const at = (a, b, c) => [a, c, -b];
  floorGrid(dataScene, (a, b) => at(a, b, -R));
  dataScene.add(segments([...at(-R, R, -R), ...at(-R, R, R)], '#52606d', 1));
  label(dataScene, 'hours studied (x₁)', at(R + 0.5, 0, -R));
  label(dataScene, 'cups of coffee (x₂)', at(0, R + 0.5, -R));
  label(dataScene, 'exam score (y)', at(-R, R, R + 0.5));

  const planeGeometry = new BufferGeometry();
  dataScene.add(new Mesh(planeGeometry, new MeshBasicMaterial({
    color: '#2c4bb5', transparent: true, opacity: 0.18, side: DoubleSide, depthWrite: false, clippingPlanes: clipping,
  })));
  const planeGrid = segments([], '#2c4bb5', 0.55);
  const sphere = new SphereGeometry(0.13, 16, 12);
  const pointMaterial = new MeshBasicMaterial({ color: '#1f2933' });
  const shadow = new CircleGeometry(0.1, 16).rotateX(-Math.PI / 2);
  const shadowMaterial = new MeshBasicMaterial({ color: '#7b8794' });
  const dots = Array.from({ length: N }, () => new Mesh(sphere, pointMaterial));
  const shadows = Array.from({ length: N }, () => new Mesh(shadow, shadowMaterial));
  const drops = segments([], '#9aa5b1', 0.45);
  const sticks = segments([], '#d9480f', 1);
  // The spread of the shadows: an ellipse two standard deviations wide, and its axes as arrows.
  const spread = fatLine('#52606d', 1.6);
  const cone = new ConeGeometry(0.16, 0.45, 16).translate(0, -0.225, 0);
  const arrows = COLORS.map(color => {
    const shaft = fatLine(color, 5);
    const head = new Mesh(cone, new MeshBasicMaterial({ color }));
    dataScene.add(shaft, head);
    return { shaft, head };
  });
  dataScene.add(planeGrid, ...dots, ...shadows, drops, sticks, spread);

  // Error bowl: b₁ along X, b₂ along −Z, the extra squared error up from the floor.
  const bowlScene = new Scene();
  /** @param {number} b1 @param {number} b2 @param {number} e */
  const bowlAt = (b1, b2, e) => [((b1 - MID) / SPAN) * 2 * R, -R + (e / BOWL_TOP) * 2 * R, (-(b2 - MID) / SPAN) * 2 * R];
  /** @param {number} b */
  const toB = b => MID + (b / (2 * R)) * SPAN;
  floorGrid(bowlScene, (a, b) => bowlAt(toB(a), toB(b), 0));
  bowlScene.add(segments([...bowlAt(LOW, LOW + SPAN, 0), ...bowlAt(LOW, LOW + SPAN, BOWL_TOP)], '#52606d', 1));
  bowlScene.add(segments([...bowlAt(LOW, 0, 0), ...bowlAt(LOW + SPAN, 0, 0), ...bowlAt(0, LOW, 0), ...bowlAt(0, LOW + SPAN, 0)], '#7b8794', 1));
  label(bowlScene, 'b₁ per hour', bowlAt(LOW + SPAN + 0.3, 0, 0));
  label(bowlScene, 'b₂ per cup', bowlAt(0, LOW + SPAN + 0.3, 0));
  label(bowlScene, 'squared error', bowlAt(LOW, LOW + SPAN, BOWL_TOP * 1.08));
  bowlScene.add(new HemisphereLight('#ffffff', '#8a94a6', 2.2));
  const sun = new DirectionalLight('#ffffff', 1.4);
  sun.position.set(3, 10, 6);
  bowlScene.add(sun);

  const CELLS = 48;
  const surfaceGeometry = new BufferGeometry();
  const index = [];
  for (let i = 0; i < CELLS; i++) for (let j = 0; j < CELLS; j++) {
    const k = i * (CELLS + 1) + j;
    index.push(k, k + 1, k + CELLS + 1, k + 1, k + CELLS + 2, k + CELLS + 1);
  }
  surfaceGeometry.setIndex(index);
  bowlScene.add(new Mesh(surfaceGeometry, new MeshLambertMaterial({
    color: '#f2a477', transparent: true, opacity: 0.85, side: DoubleSide, clippingPlanes: clipping,
  })));
  const surfaceGrid = segments([], '#b8400d', 0.4);
  const slices = COLORS.map(color => fatLine(color, 4));
  // Markers stay visible through the bowl's walls.
  const bestMarker = new Mesh(new SphereGeometry(0.12, 16, 12), new MeshBasicMaterial({ color: '#ffffff', depthTest: false, transparent: true }));
  const current = new Mesh(new SphereGeometry(0.2, 16, 12), new MeshBasicMaterial({ color: '#2c4bb5', depthTest: false, transparent: true }));
  bestMarker.renderOrder = current.renderOrder = 10;
  const currentDrop = segments([], '#2c4bb5', 0.6);
  bowlScene.add(surfaceGrid, ...slices, bestMarker, current, currentDrop);

  const labelRenderers = { data: makeLabels('data'), bowl: makeLabels('bowl') };
  const scenes = { data: dataScene, bowl: bowlScene };
  /** @type {View} */
  let view = 'data';
  const caption = el('caption');
  const viewButtons = /** @type {HTMLButtonElement[]} */ ([...document.querySelectorAll('#views button')]);
  /** @param {View} next */
  const show = next => {
    view = next;
    caption.textContent = CAPTIONS[view];
    renderer.domElement.setAttribute('aria-label', view === 'data'
      ? 'Students as points: hours studied and cups of coffee on the floor, exam score as height, with the fitted plane'
      : 'The squared error as a surface over b₁ and b₂');
    for (const button of viewButtons) button.setAttribute('aria-pressed', String(button.dataset.view === view));
    labelRenderers.data.domElement.hidden = view !== 'data';
    labelRenderers.bowl.domElement.hidden = view !== 'bowl';
    resize();
  };
  for (const button of viewButtons) {
    button.addEventListener('click', () => { show(/** @type {View} */ (button.dataset.view)); observe({ effort: 0.3 }); });
  }

  scene3d.refit = () => {
    const lines = [];
    for (let i = 0; i < N; i++) {
      dots[i].position.fromArray(at(data.x1[i], x2[i], data.y[i]));
      shadows[i].position.fromArray(at(data.x1[i], x2[i], -R + 0.01));
      lines.push(...at(data.x1[i], x2[i], -R), ...at(data.x1[i], x2[i], data.y[i]));
    }
    setSegments(drops, lines);

    const [m1, m2] = fit.means;
    const lengths = fit.eigen.map(eigenvalue => 2 * Math.sqrt(eigenvalue / N));
    const ring = [];
    for (let k = 0; k <= 96; k++) {
      const angle = (k / 96) * 2 * Math.PI;
      const p = lengths[0] * Math.cos(angle), q = lengths[1] * Math.sin(angle);
      ring.push(...at(m1 + p * fit.axes[0][0] + q * fit.axes[1][0], m2 + p * fit.axes[0][1] + q * fit.axes[1][1], -R + 0.02));
    }
    spread.geometry.setPositions(ring);
    arrows.forEach(({ shaft, head }, i) => {
      const [u, v] = fit.axes[i];
      const tip = at(m1 + lengths[i] * u, m2 + lengths[i] * v, -R + 0.03);
      shaft.visible = head.visible = lengths[i] > 0.3;
      shaft.geometry.setPositions([...at(m1, m2, -R + 0.03), ...tip]);
      head.position.fromArray(tip);
      head.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(...at(u, v, 0)).normalize());
    });

    const positions = [];
    for (let i = 0; i <= CELLS; i++) for (let j = 0; j <= CELLS; j++) {
      const b1 = LOW + (j / CELLS) * SPAN, b2 = LOW + (i / CELLS) * SPAN;
      positions.push(...bowlAt(b1, b2, extra(b1, b2)));
    }
    surfaceGeometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    surfaceGeometry.computeVertexNormals();
    const grid = [];
    for (let line = 0; line <= CELLS; line += 4) for (let step = 0; step < CELLS; step++) {
      for (const [i, j, i2, j2] of [[line, step, line, step + 1], [step, line, step + 1, line]]) {
        grid.push(...positions.slice((i * (CELLS + 1) + j) * 3, (i * (CELLS + 1) + j) * 3 + 3),
          ...positions.slice((i2 * (CELLS + 1) + j2) * 3, (i2 * (CELLS + 1) + j2) * 3 + 3));
      }
    }
    setSegments(surfaceGrid, grid);
    // The tilt charts' curves: the bowl cut along each direction through its lowest point.
    slices.forEach((slice, i) => {
      const [u, v] = fit.axes[i];
      const points = [];
      for (let t = -6; t <= 6; t += 0.01) {
        const b1 = fit.best[0] + t * u, b2 = fit.best[1] + t * v, e = fit.eigen[i] * t * t;
        if (e <= BOWL_TOP && b1 >= LOW && b1 <= LOW + SPAN && b2 >= LOW && b2 <= LOW + SPAN) points.push(...bowlAt(b1, b2, e + 0.4));
      }
      slice.visible = points.length >= 6;
      if (slice.visible) slice.geometry.setPositions(points);
    });
    bestMarker.position.fromArray(bowlAt(fit.best[0], fit.best[1], 0.4));
  };

  scene3d.update = () => {
    const [b1, b2] = coefficients;
    const b0 = intercept();
    /** @param {number} a @param {number} b */
    const height = (a, b) => b0 + b1 * a + b2 * b;
    /** @param {number} a @param {number} b */
    const corner = (a, b) => at(a, b, height(a, b));
    planeGeometry.setAttribute('position', new Float32BufferAttribute([
      ...corner(-R, -R), ...corner(R, -R), ...corner(R, R), ...corner(-R, -R), ...corner(R, R), ...corner(-R, R),
    ], 3));
    const grid = [];
    for (let t = -R; t <= R; t++) grid.push(...corner(t, -R), ...corner(t, R), ...corner(-R, t), ...corner(R, t));
    setSegments(planeGrid, grid);
    const residuals = [];
    for (let i = 0; i < N; i++) {
      residuals.push(...at(data.x1[i], x2[i], data.y[i]), ...at(data.x1[i], x2[i], Math.max(-R, Math.min(R, height(data.x1[i], x2[i])))));
    }
    setSegments(sticks, residuals);

    const e = Math.min(extra(b1, b2), BOWL_TOP);
    const inside = b1 >= LOW && b1 <= LOW + SPAN && b2 >= LOW && b2 <= LOW + SPAN;
    current.visible = currentDrop.visible = inside;
    current.position.fromArray(bowlAt(b1, b2, e + 0.4));
    setSegments(currentDrop, [...bowlAt(b1, b2, 0), ...bowlAt(b1, b2, e)]);
    requestRender();
  };

  function resize() {
    const { clientWidth: width, clientHeight: height } = stage;
    renderer.setSize(width, height, false);
    labelRenderers.data.setSize(width, height);
    labelRenderers.bowl.setSize(width, height);
    for (const material of fatMaterials) material.resolution.set(width, height);
    // Keep the box in view, in the space above the caption.
    const share = Math.min(0.4, (caption.offsetHeight + 20) / Math.max(height, 1));
    const fits = 1.8 * R;
    const half = Math.max(fits, (fits * height * (1 - share)) / Math.max(width, 1));
    const total = (2 * half) / (1 - share);
    const halfWidth = (total * width) / Math.max(height, 1) / 2;
    camera.top = half;
    camera.bottom = half - total;
    camera.left = -halfWidth;
    camera.right = halfWidth;
    camera.updateProjectionMatrix();
    requestRender();
  }

  let pending = false;
  function requestRender() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      renderer.render(scenes[view], camera);
      labelRenderers[view].render(scenes[view], camera);
    });
  }
  controls.addEventListener('change', requestRender);
  new ResizeObserver(resize).observe(stage);
  show('data');
}
