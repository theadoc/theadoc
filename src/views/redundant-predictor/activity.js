import { observe, state } from 'theadoc';
import {
  BufferGeometry, CircleGeometry, DoubleSide, Float32BufferAttribute, LineBasicMaterial, LineSegments, Mesh,
  MeshBasicMaterial, OrthographicCamera, Plane, Scene, SphereGeometry, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';

/** Half the side of the box the scene lives in: x₁, x₂ and y all run from −R to R. */
const R = 4;
const N = 24;
/** The points follow y = TRUE_B0 + TRUE_B1·x₁ + noise: x₂ never matters on its own. */
const TRUE_B0 = 0.4;
const TRUE_B1 = 0.7;
/** Coefficient plot: b₁ and b₂ from LOW to LOW + SPAN, drawn in a square from (PX, PY) of side SIDE. */
const LOW = -1.25;
const SPAN = 3.5;
const PX = 34;
const PY = 8;
const SIDE = 210;
/** Contours of extra squared error above the minimum. */
const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => 2 * k * k);

/** @param {string} id */
const el = id => /** @type {HTMLElement} */ (document.getElementById(id));
const stage = el('stage');
const info = /** @type {HTMLInputElement} */ (el('info'));
const svg = /** @type {SVGSVGElement} */ (/** @type {unknown} */ (el('coefficients')));
const handle = el('handle');

// ── Data and fitting ────────────────────────────────────────────────────────

/** @param {number[]} values */
const mean = values => values.reduce((a, v) => a + v, 0) / values.length;
/** Roughly normal noise. */
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 2;

/** @type {number[]} */ let x1 = [];
/** Independent of x₁ and scaled like it, so that r·x₁ + s·z with r² + s² = 1 has x₁'s spread and correlation r. */
/** @type {number[]} */ let z = [];
/** @type {number[]} */ let y = [];
/** @type {number[]} */ let x2 = [];

function newData() {
  x1 = Array.from({ length: N }, () => -3 + 6 * Math.random());
  const m1 = mean(x1);
  const c1 = x1.map(v => v - m1);
  const ss1 = c1.reduce((a, v) => a + v * v, 0);
  const raw = x1.map(() => gauss());
  const mr = mean(raw);
  const projection = raw.reduce((a, v, i) => a + (v - mr) * c1[i], 0) / ss1;
  const orthogonal = raw.map((v, i) => v - mr - projection * c1[i]);
  const scale = Math.sqrt(ss1 / orthogonal.reduce((a, v) => a + v * v, 0));
  z = orthogonal.map(v => v * scale);
  y = x1.map(v => TRUE_B0 + TRUE_B1 * v + 0.75 * gauss());
}

/** Share of x₂'s variance that x₁ does not explain. */
const unexplained = () => info.valueAsNumber / 100;
const correlation = () => Math.sqrt(1 - unexplained());

function placeX2() {
  const r = correlation();
  const s = Math.sqrt(unexplained());
  x2 = x1.map((v, i) => r * v + s * z[i]);
}

/**
 * Centered sums of squares and the least-squares coefficients. When x₂ is an exact copy of x₁ the Gram matrix is
 * singular and every point of a line fits equally well: take the shortest (b₁, b₂), as a pseudo-inverse does.
 */
function analyse() {
  const m1 = mean(x1), m2 = mean(x2), my = mean(y);
  let a = 0, b = 0, d = 0, c1 = 0, c2 = 0;
  for (let i = 0; i < N; i++) {
    const u = x1[i] - m1, v = x2[i] - m2, w = y[i] - my;
    a += u * u; b += u * v; d += v * v; c1 += u * w; c2 += v * w;
  }
  const half = (a + d) / 2;
  const root = Math.sqrt(((a - d) / 2) ** 2 + b * b);
  const l1 = half + root;
  const l2 = Math.max(0, half - root);
  let v1 = Math.abs(b) > 1e-12 ? [l1 - d, b] : a >= d ? [1, 0] : [0, 1];
  const length = Math.hypot(v1[0], v1[1]);
  v1 = [v1[0] / length, v1[1] / length];
  const v2 = [-v1[1], v1[0]];
  let best = [0, 0];
  for (const [l, v] of /** @type {[number, number[]][]} */ ([[l1, v1], [l2, v2]])) {
    if (l <= 1e-9 * l1) continue;
    const k = (v[0] * c1 + v[1] * c2) / l;
    best = [best[0] + k * v[0], best[1] + k * v[1]];
  }
  return { means: [m1, m2, my], eigen: [l1, l2], angle: Math.atan2(v1[1], v1[0]), best };
}

/** @type {ReturnType<typeof analyse>} */
let fit;
/** Current b₁, b₂; b₀ always follows as the best intercept for them. */
let coefficients = [0, 0];
/** Whether the coefficients stick to the best fit as the data change. */
let following = true;

const intercept = () => fit.means[2] - coefficients[0] * fit.means[0] - coefficients[1] * fit.means[1];

/** @param {number[]} b */
function squaredError(b) {
  const b0 = fit.means[2] - b[0] * fit.means[0] - b[1] * fit.means[1];
  return y.reduce((sum, v, i) => sum + (v - b0 - b[0] * x1[i] - b[1] * x2[i]) ** 2, 0);
}

// ── Coefficient plot ────────────────────────────────────────────────────────

const K = SIDE / SPAN;
/** @param {number} b */
const sx = b => PX + (b - LOW) * K;
/** @param {number} b */
const sy = b => PY + SIDE - (b - LOW) * K;

el('axes').innerHTML = [-1, 0, 1, 2].map(t =>
  `<path class="${t === 0 ? 'axis' : ''}" d="M${sx(t)} ${PY}v${SIDE}M${PX} ${sy(t)}h${SIDE}"/>` +
  `<text x="${sx(t)}" y="${PY + SIDE + 14}" text-anchor="middle">${t < 0 ? '−' : ''}${Math.abs(t)}</text>` +
  `<text x="${PX - 6}" y="${sy(t) + 4}" text-anchor="end">${t < 0 ? '−' : ''}${Math.abs(t)}</text>`,
).join('') + `<path d="M${PX} ${PY}h${SIDE}v${SIDE}h${-SIDE}z"/>` +
  `<text class="name" x="${PX + SIDE}" y="${PY + SIDE + 29}" text-anchor="end">b₁ (weight of x₁)</text>` +
  `<text class="name" x="4" y="${PY + 2}" dominant-baseline="hanging" transform="rotate(-90 4 ${PY + 2})" text-anchor="end">b₂ (weight of x₂)</text>`;

function drawContours() {
  const [l1, l2] = fit.eigen;
  const [b1, b2] = fit.best;
  const degrees = (-fit.angle * 180) / Math.PI;
  /** @param {number} level @param {number} l */
  const radius = (level, l) => Math.min(5000, Math.sqrt(level / Math.max(l, 1e-12)) * K);
  el('contours').innerHTML = LEVELS.slice().reverse().map(level =>
    `<ellipse rx="${radius(level, l1)}" ry="${radius(level, l2)}" fill-opacity="0.1" stroke-opacity="0.35"` +
    ` transform="translate(${sx(b1)} ${sy(b2)}) rotate(${degrees})"/>`,
  ).join('');
  el('best').setAttribute('cx', String(sx(b1)));
  el('best').setAttribute('cy', String(sy(b2)));
}

/** @param {number} v @param {number} digits */
const signed = (v, digits = 2) => `${v < 0 ? '−' : '+'} ${Math.abs(v).toFixed(digits)}`;

function update() {
  if (following) coefficients = [...fit.best];
  const [b1, b2] = coefficients;
  handle.setAttribute('cx', String(sx(b1)));
  handle.setAttribute('cy', String(sy(b2)));
  handle.setAttribute('aria-valuetext', `b₁ ${b1.toFixed(2)}, b₂ ${b2.toFixed(2)}`);
  const b0 = intercept();
  el('equation').textContent = `y = ${b0 < 0 ? '−' : ''}${Math.abs(b0).toFixed(2)} ${signed(b1)}·x₁ ${signed(b2)}·x₂`;
  const error = squaredError(coefficients);
  const gap = error - squaredError(fit.best);
  el('sse').textContent = error.toFixed(2);
  el('gap').textContent = gap < 0.005 ? 'as small as it gets' : `${gap.toFixed(2)} above the best fit`;
  updatePlane(b0, b1, b2);
}

function describe() {
  const u = unexplained();
  const r = correlation();
  el('info-value').textContent = `${Math.round(u * 100)}%`;
  el('info-note').textContent = u === 0
    ? 'x₂ is an exact copy of x₁ (correlation 1). The points stand on one diagonal line of the floor, so the plane can swing around them without changing the error: every b₁ and b₂ with the same sum fits equally well.'
    : u < 0.15
      ? `x₂ is almost a copy of x₁ (correlation ${r.toFixed(3)}). There is one best fit again, but the error barely rises along a long valley, and the little that x₂ adds on its own is mostly noise: b₁ and b₂ can land far apart.`
      : `x₂ varies on its own (correlation ${r.toFixed(2)}). The points spread across the floor and pin the plane down: b₂ settles near 0, as x₂ adds nothing to y.`;
}

function refit() {
  placeX2();
  fit = analyse();
  describe();
  drawContours();
  placePoints();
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
  const matrix = svg.getScreenCTM();
  if (!matrix) return;
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  const clamp = (/** @type {number} */ v) => Math.min(LOW + SPAN, Math.max(LOW, v));
  choose(clamp(LOW + (point.x - PX) / K), clamp(LOW + (PY + SIDE - point.y) / K));
}

svg.addEventListener('pointerdown', event => {
  svg.setPointerCapture(event.pointerId);
  handle.focus();
  pick(event);
});
svg.addEventListener('pointermove', event => { if (svg.hasPointerCapture(event.pointerId)) pick(event); });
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
el('new').addEventListener('click', () => { following = true; newData(); refit(); });

// ── Scene ───────────────────────────────────────────────────────────────────

/** @type {(b0: number, b1: number, b2: number) => void} */
let updatePlane = () => {};
/** @type {() => void} */
let placePoints = () => {};

const saved = state.get('info');
if (typeof saved === 'number' && saved >= 0 && saved <= 100) info.value = String(saved);
newData();

/** @returns {boolean} */
function hasWebGL() {
  try { return Boolean(document.createElement('canvas').getContext('webgl2')); } catch { return false; }
}

if (hasWebGL()) buildScene();
else el('no-webgl').hidden = false;
refit();

function buildScene() {
  el('caption').textContent = 'Drag to turn the scene. Each point stands above the floor at its x₁ and x₂, at the height of its y; orange sticks are its error against the blue plane.';
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.localClippingEnabled = true;
  renderer.domElement.setAttribute('role', 'img');
  renderer.domElement.setAttribute('aria-label', 'Data points above a floor spanned by x₁ and x₂, with the fitted regression plane');
  stage.prepend(renderer.domElement);
  const labelRenderer = new CSS2DRenderer();
  labelRenderer.domElement.className = 'labels';
  stage.append(labelRenderer.domElement);

  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.minZoom = 0.6;
  controls.maxZoom = 4;
  camera.position.set(0.55, 0.5, 1).normalize().multiplyScalar(60);
  camera.lookAt(0, 0, 0);
  controls.update();

  // x₁ runs along X, x₂ along −Z (away from the viewer), y up.
  /** @param {number} a @param {number} b @param {number} c */
  const at = (a, b, c) => [a, c, -b];

  /** @param {number[]} points @param {string} color @param {number} opacity */
  const segments = (points, color, opacity) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
    return new LineSegments(geometry, new LineBasicMaterial({ color, transparent: opacity < 1, opacity }));
  };

  const floor = [];
  for (let t = -R; t <= R; t++) floor.push(...at(t, -R, -R), ...at(t, R, -R), ...at(-R, t, -R), ...at(R, t, -R));
  scene.add(segments(floor, '#c3ccd8', 0.8));
  scene.add(segments([
    ...at(-R, 0, -R), ...at(R, 0, -R), ...at(0, -R, -R), ...at(0, R, -R), ...at(-R, R, -R), ...at(-R, R, R),
  ], '#52606d', 1));

  /** @param {string} text @param {number[]} position */
  const label = (text, position) => {
    const element = document.createElement('div');
    element.className = 'axis-label';
    element.textContent = text;
    const object = new CSS2DObject(element);
    object.position.fromArray(position);
    scene.add(object);
  };
  label('x₁', at(R + 0.5, 0, -R));
  label('x₂', at(0, R + 0.5, -R));
  label('y', at(-R, R, R + 0.5));

  const clipping = [new Plane(new Vector3(0, -1, 0), R), new Plane(new Vector3(0, 1, 0), R)];
  const planeGeometry = new BufferGeometry();
  const planeMesh = new Mesh(planeGeometry, new MeshBasicMaterial({
    color: '#2c4bb5', transparent: true, opacity: 0.18, side: DoubleSide, depthWrite: false, clippingPlanes: clipping,
  }));
  const planeGrid = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color: '#2c4bb5', transparent: true, opacity: 0.55, clippingPlanes: clipping }));
  scene.add(planeMesh, planeGrid);

  const sphere = new SphereGeometry(0.13, 16, 12);
  const pointMaterial = new MeshBasicMaterial({ color: '#1f2933' });
  const shadow = new CircleGeometry(0.1, 16).rotateX(-Math.PI / 2);
  const shadowMaterial = new MeshBasicMaterial({ color: '#7b8794' });
  const dots = Array.from({ length: N }, () => new Mesh(sphere, pointMaterial));
  const shadows = Array.from({ length: N }, () => new Mesh(shadow, shadowMaterial));
  scene.add(...dots, ...shadows);
  const drops = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color: '#9aa5b1', transparent: true, opacity: 0.45 }));
  const sticks = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color: '#d9480f' }));
  scene.add(drops, sticks);

  placePoints = () => {
    const lines = [];
    for (let i = 0; i < N; i++) {
      dots[i].position.fromArray(at(x1[i], x2[i], y[i]));
      shadows[i].position.fromArray(at(x1[i], x2[i], -R + 0.01));
      lines.push(...at(x1[i], x2[i], -R), ...at(x1[i], x2[i], y[i]));
    }
    drops.geometry.setAttribute('position', new Float32BufferAttribute(lines, 3));
  };

  updatePlane = (b0, b1, b2) => {
    /** @param {number} a @param {number} b */
    const height = (a, b) => b0 + b1 * a + b2 * b;
    const corner = (/** @type {number} */ a, /** @type {number} */ b) => at(a, b, height(a, b));
    planeGeometry.setAttribute('position', new Float32BufferAttribute([
      ...corner(-R, -R), ...corner(R, -R), ...corner(R, R), ...corner(-R, -R), ...corner(R, R), ...corner(-R, R),
    ], 3));
    const grid = [];
    for (let t = -R; t <= R; t++) grid.push(...corner(t, -R), ...corner(t, R), ...corner(-R, t), ...corner(R, t));
    planeGrid.geometry.setAttribute('position', new Float32BufferAttribute(grid, 3));
    const residuals = [];
    for (let i = 0; i < N; i++) residuals.push(...at(x1[i], x2[i], y[i]), ...at(x1[i], x2[i], Math.max(-R, Math.min(R, height(x1[i], x2[i])))));
    sticks.geometry.setAttribute('position', new Float32BufferAttribute(residuals, 3));
    requestRender();
  };

  const caption = el('caption');
  function resize() {
    const { clientWidth: width, clientHeight: height } = stage;
    renderer.setSize(width, height, false);
    labelRenderer.setSize(width, height);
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
      renderer.render(scene, camera);
      labelRenderer.render(scene, camera);
    });
  }
  controls.addEventListener('change', requestRender);
  new ResizeObserver(resize).observe(stage);
  resize();
}
