import { observe, state } from 'theadoc';
import {
  BufferGeometry, Color, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial,
  OrthographicCamera, Quaternion, Scene, SphereGeometry, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';

/** @typedef {{ enabled: boolean, amplitude: number, frequency: number, phase: number }} Wave */
/** @typedef {'perspective' | 'time' | 'frequency'} View */

/** Seconds of signal shown. */
const DURATION = 1;
/** Scene units per second, along x. */
const XS = 8;
/** Highest frequency on the axis, in Hz. */
const FMAX = 7;
/** Scene units per hertz, along −z, so that frequency runs away from the time-domain camera. */
const ZS = 1.1;
/** Half the height of the walls, in amplitude units. */
const YMAX = 3;
const SAMPLES = 600;
const COLORS = ['#d9480f', '#1c7ed6', '#2b8a3e'];
const SUM_COLOR = '#1f2933';
/** A square wave's first three harmonics: the sum already looks square-ish. */
const DEFAULTS = /** @type {Wave[]} */ ([
  { enabled: true, amplitude: 1, frequency: 1, phase: 0 },
  { enabled: true, amplitude: 0.35, frequency: 3, phase: 0 },
  { enabled: true, amplitude: 0.2, frequency: 5, phase: 0 },
]);

const DIRECTIONS = {
  perspective: new Vector3(0.75, 0.6, 1).normalize(),
  time: new Vector3(0, 0, 1),
  frequency: new Vector3(1, 0, 0),
};
const CAPTIONS = {
  perspective: 'Each sine runs along time and sits at its own frequency. The dark curve in front is their sum. Drag to turn the scene, or pick a domain above.',
  time: 'Time domain: looking along the frequency axis, all sines land on one time axis and add up to the dark curve, the signal an oscilloscope shows.',
  frequency: 'Frequency domain: looking along the time axis, each sine collapses to a line at its frequency, as tall as its amplitude. That is the spectrum. Phase vanishes from this view.',
};

const stage = /** @type {HTMLElement} */ (document.getElementById('stage'));
const caption = /** @type {HTMLElement} */ (document.getElementById('caption'));
const viewButtons = /** @type {HTMLButtonElement[]} */ ([...document.querySelectorAll('#views button')]);
const showSum = /** @type {HTMLInputElement} */ (document.getElementById('show-sum'));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/** @returns {Wave[]} */
function loadWaves() {
  const saved = state.get('waves');
  if (!Array.isArray(saved) || saved.length !== DEFAULTS.length) return structuredClone(DEFAULTS);
  return DEFAULTS.map((fallback, index) => {
    const wave = saved[index] ?? {};
    /** @param {'amplitude' | 'frequency' | 'phase'} key @param {number} low @param {number} high */
    const number = (key, low, high) => (typeof wave[key] === 'number' && wave[key] >= low && wave[key] <= high ? wave[key] : fallback[key]);
    return {
      enabled: typeof wave.enabled === 'boolean' ? wave.enabled : true,
      amplitude: number('amplitude', 0, 1.5), frequency: number('frequency', 0.5, 6), phase: number('phase', -180, 180),
    };
  });
}

const waves = loadWaves();

/** @param {Wave} wave @param {number} t */
const valueAt = (wave, t) => (wave.enabled ? wave.amplitude * Math.sin(2 * Math.PI * wave.frequency * t + (wave.phase * Math.PI) / 180) : 0);

/** @param {number} value @param {number} digits */
const signed = (value, digits = 0) => (value < 0 ? '−' : '') + Math.abs(value).toFixed(digits);

// ── Controls ────────────────────────────────────────────────────────────────

const template = /** @type {HTMLTemplateElement} */ (document.getElementById('wave-template'));
const waveList = /** @type {HTMLElement} */ (document.getElementById('waves'));
/** @type {(() => void)[]} */
const refreshers = [];

waves.forEach((wave, index) => {
  const card = /** @type {HTMLFieldSetElement} */ (/** @type {DocumentFragment} */ (template.content.cloneNode(true)).firstElementChild);
  card.style.setProperty('--color', COLORS[index]);
  /** @type {HTMLElement} */ (card.querySelector('.name')).textContent = `Wave ${index + 1}`;
  const enabled = /** @type {HTMLInputElement} */ (card.querySelector('.enabled'));
  const formula = /** @type {HTMLOutputElement} */ (card.querySelector('.formula'));
  const sliders = /** @type {HTMLInputElement[]} */ ([...card.querySelectorAll('input[type="range"]')]);
  const outputs = Object.fromEntries([...card.querySelectorAll('output[data-for]')].map(node => [/** @type {HTMLElement} */ (node).dataset.for, node]));
  const formats = {
    amplitude: (/** @type {number} */ v) => v.toFixed(2),
    frequency: (/** @type {number} */ v) => `${v} Hz`,
    phase: (/** @type {number} */ v) => `${signed(v)}°`,
  };

  const refresh = () => {
    enabled.checked = wave.enabled;
    for (const slider of sliders) {
      const key = /** @type {'amplitude' | 'frequency' | 'phase'} */ (slider.dataset.key);
      slider.value = String(wave[key]);
      slider.disabled = !wave.enabled;
      outputs[key].textContent = formats[key](wave[key]);
    }
    const phase = wave.phase === 0 ? '' : ` ${wave.phase < 0 ? '−' : '+'} ${Math.abs(wave.phase)}°`;
    formula.textContent = `${wave.amplitude.toFixed(2)} · sin(2π · ${wave.frequency} Hz · t${phase})`;
  };
  refreshers.push(refresh);

  enabled.addEventListener('change', () => { wave.enabled = enabled.checked; changed(); });
  for (const slider of sliders) {
    slider.addEventListener('input', () => {
      wave[/** @type {'amplitude' | 'frequency' | 'phase'} */ (slider.dataset.key)] = Number(slider.value);
      changed();
    });
  }
  waveList.append(card);
});

showSum.addEventListener('change', () => { rebuild(); });
/** @type {HTMLElement} */ (document.getElementById('reset')).addEventListener('click', () => {
  DEFAULTS.forEach((wave, index) => Object.assign(waves[index], wave));
  changed();
});

function changed() {
  state.set('waves', waves);
  observe({ effort: 0.3 });
  rebuild();
}

// ── Scene ───────────────────────────────────────────────────────────────────

/** @returns {boolean} */
function hasWebGL() {
  try { return Boolean(document.createElement('canvas').getContext('webgl2')); } catch { return false; }
}

if (!hasWebGL()) {
  /** @type {HTMLElement} */ (document.getElementById('no-webgl')).hidden = false;
  refreshers.forEach(refresh => refresh());
  throw new Error('WebGL unavailable');
}

const renderer = new WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.domElement.setAttribute('role', 'img');
renderer.domElement.setAttribute('aria-label', 'Three sine waves drawn along a time axis, each placed at its frequency on a second axis, with their amplitude spectrum on the side wall.');
stage.prepend(renderer.domElement);

const labelRenderer = new CSS2DRenderer();
labelRenderer.domElement.className = 'labels';
stage.append(labelRenderer.domElement);

const scene = new Scene();
const target = new Vector3((DURATION * XS) / 2, 0, (-FMAX * ZS) / 2);
const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
camera.up.set(0, 1, 0);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(target);
controls.enableDamping = false;
controls.enablePan = false;
controls.minZoom = 0.5;
controls.maxZoom = 6;

/** @param {number[]} points @param {string} color @param {number} opacity */
function segments(points, color, opacity) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
  return new LineSegments(geometry, new LineBasicMaterial({ color, transparent: opacity < 1, opacity }));
}

const XEND = DURATION * XS;
const ZEND = -FMAX * ZS;

// The front wall holds the time domain, the right wall the frequency domain, the floor sits at zero amplitude.
const grid = [];
for (let y = -YMAX; y <= YMAX; y++) grid.push(0, y, 0, XEND, y, 0, XEND, y, 0, XEND, y, ZEND);
for (let t = 0; t <= DURATION + 1e-9; t += 0.25) grid.push(t * XS, -YMAX, 0, t * XS, YMAX, 0, t * XS, 0, 0, t * XS, 0, ZEND);
for (let f = 1; f <= FMAX; f++) grid.push(XEND, -YMAX, -f * ZS, XEND, YMAX, -f * ZS, 0, 0, -f * ZS, XEND, 0, -f * ZS);
scene.add(segments(grid, '#c3ccd8', 0.7));
scene.add(segments([
  0, -YMAX, 0, 0, YMAX, 0, // amplitude axis
  0, 0, 0, XEND, 0, 0, // time axis
  XEND, 0, 0, XEND, 0, ZEND, // frequency axis
], '#52606d', 1));

/** @type {{ object: CSS2DObject, axis: Vector3 }[]} */
const labels = [];
/** @param {string} text @param {Vector3} position @param {Vector3} axis @param {string} className @param {[number, number]} shift in em */
function label(text, position, axis, className, shift) {
  const element = document.createElement('div');
  element.className = className;
  element.textContent = text;
  element.style.translate = `${shift[0]}em ${shift[1]}em`;
  element.style.textShadow = '0 0 3px #fff, 0 0 3px #fff, 0 0 2px #fff';
  const object = new CSS2DObject(element);
  object.position.copy(position);
  scene.add(object);
  labels.push({ object, axis });
}
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
for (let t = 0; t <= DURATION + 1e-9; t += 0.25) label(String(t), new Vector3(t * XS, -YMAX, 0), X, 'tick-label', [0, 0.9]);
label('time (s)', new Vector3(XEND / 2, -YMAX, 0), X, 'axis-label', [0, 2.1]);
for (let f = 1; f <= FMAX; f++) label(String(f), new Vector3(XEND, -YMAX, -f * ZS), Z, 'tick-label', [0, 0.9]);
label('frequency (Hz)', new Vector3(XEND, -YMAX, ZEND / 2), Z, 'axis-label', [0, 2.1]);
for (let y = -YMAX; y <= YMAX; y++) label(signed(y), new Vector3(0, y, 0), Y, 'tick-label', [-1.2, 0]);
label('amplitude', new Vector3(0, YMAX, 0), Y, 'axis-label', [0, -1.2]);

// Waves, their stems in the spectrum, and their sum.
/** @param {string} color @param {number} width */
const lineMaterial = (color, width) => new LineMaterial({ color: new Color(color).getHex(), linewidth: width, transparent: true });
const curves = waves.map((_, index) => {
  const line = new Line2(new LineGeometry(), lineMaterial(COLORS[index], 2.6));
  line.frustumCulled = false;
  const stem = new Line2(new LineGeometry(), lineMaterial(COLORS[index], 5));
  stem.frustumCulled = false;
  const tip = new Mesh(new SphereGeometry(0.12, 16, 12), new MeshBasicMaterial({ color: COLORS[index], transparent: true }));
  const group = new Group();
  group.add(line, stem, tip);
  scene.add(group);
  return { group, line, stem, tip };
});
const sum = new Line2(new LineGeometry(), lineMaterial(SUM_COLOR, 3.6));
sum.frustumCulled = false;
scene.add(sum);
const materials = [sum.material, ...curves.flatMap(curve => [curve.line.material, curve.stem.material])];

function rebuild() {
  refreshers.forEach(refresh => refresh());
  const total = new Float32Array((SAMPLES + 1) * 3);
  waves.forEach((wave, index) => {
    const { group, line, stem, tip } = curves[index];
    group.visible = wave.enabled;
    const z = -wave.frequency * ZS;
    const points = new Float32Array((SAMPLES + 1) * 3);
    for (let i = 0; i <= SAMPLES; i++) {
      const t = (i / SAMPLES) * DURATION;
      const v = valueAt(wave, t);
      points.set([t * XS, v, z], i * 3);
      total[i * 3] = t * XS;
      total[i * 3 + 1] += v;
    }
    line.geometry.setPositions(points);
    stem.geometry.setPositions([XEND, 0, z, XEND, wave.amplitude, z]);
    tip.position.set(XEND, wave.amplitude, z);
    tip.visible = wave.amplitude > 0;
  });
  sum.geometry.setPositions(total);
  sum.visible = showSum.checked;
  requestRender();
}

// ── Viewpoints ──────────────────────────────────────────────────────────────

/** Half the frustum height that fits the scene seen from `direction`. @param {Vector3} direction */
function fit(direction) {
  const forward = direction.clone().negate();
  const right = new Vector3().crossVectors(forward, Y);
  if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
  right.normalize();
  const up = new Vector3().crossVectors(right, forward).normalize();
  let width = 0;
  let height = 0;
  for (const x of [0, XEND]) for (const y of [-YMAX, YMAX]) for (const z of [0, ZEND]) {
    const corner = new Vector3(x, y, z).sub(target);
    width = Math.max(width, Math.abs(corner.dot(right)));
    height = Math.max(height, Math.abs(corner.dot(up)));
  }
  const aspect = stage.clientWidth / Math.max(stage.clientHeight * (1 - reserved()), 1);
  return Math.max(height * 1.22, (width * 1.22) / aspect) + 0.4;
}

let halfHeight = fit(DIRECTIONS.perspective);

/** The share of the stage's height the caption covers at the bottom, kept free of the scene. */
function reserved() {
  return Math.min(0.4, (caption.offsetHeight + 20) / Math.max(stage.clientHeight, 1));
}

function applyFrustum() {
  const share = reserved();
  const total = (2 * halfHeight) / (1 - share);
  const halfWidth = (total * stage.clientWidth) / Math.max(stage.clientHeight, 1) / 2;
  camera.top = halfHeight;
  camera.bottom = halfHeight - total;
  camera.left = -halfWidth;
  camera.right = halfWidth;
  camera.updateProjectionMatrix();
}

/** @param {Vector3} direction */
function place(direction) {
  camera.position.copy(target).addScaledVector(direction, 60);
  camera.lookAt(target);
  controls.update();
}

/** @type {number | null} */
let animation = null;

/** @param {View} view */
function goTo(view) {
  if (animation !== null) cancelAnimationFrame(animation);
  const from = camera.position.clone().sub(target).normalize();
  const to = DIRECTIONS[view];
  const fromHeight = halfHeight / camera.zoom;
  const toHeight = fit(to);
  camera.zoom = 1;
  const rotation = new Quaternion().setFromUnitVectors(from, to);
  const identity = new Quaternion();
  const started = performance.now();
  const duration = reducedMotion ? 0 : 750;
  const step = () => {
    const linear = duration ? Math.min(1, (performance.now() - started) / duration) : 1;
    const eased = linear < 0.5 ? 4 * linear ** 3 : 1 - (-2 * linear + 2) ** 3 / 2;
    const turn = identity.clone().slerp(rotation, eased);
    place(linear === 1 ? to.clone() : from.clone().applyQuaternion(turn));
    halfHeight = fromHeight + (toHeight - fromHeight) * eased;
    applyFrustum();
    render();
    animation = linear < 1 ? requestAnimationFrame(step) : null;
  };
  step();
}

for (const button of viewButtons) {
  button.addEventListener('click', () => {
    goTo(/** @type {View} */ (button.dataset.view));
    observe({ effort: 0.3 });
  });
}

/** 0 until `a` gets close to 1, then up to 1: how edge-on something is. @param {number} a */
const edgeOn = a => Math.min(1, Math.max(0, (Math.abs(a) - 0.88) / 0.1));

/** @type {View | null} */
let shown = null;

function render() {
  const direction = camera.position.clone().sub(target).normalize();
  // Hide what a viewpoint folds onto itself: the sum seen from the time axis, the stems seen from the frequency axis.
  const alongTime = edgeOn(direction.x);
  const alongFrequency = edgeOn(direction.z);
  sum.material.opacity = 1 - alongTime;
  for (const { stem, tip } of curves) {
    stem.material.opacity = 1 - alongFrequency;
    tip.material.opacity = 1 - alongFrequency;
  }
  for (const { line } of curves) line.material.opacity = 1 - 0.55 * alongTime;
  for (const { object, axis } of labels) {
    const fade = 1 - edgeOn(direction.dot(axis));
    object.element.style.opacity = String(fade);
    object.visible = fade > 0.02;
  }

  /** @type {View} */
  const view = Math.abs(direction.z) > 0.985 ? 'time' : Math.abs(direction.x) > 0.985 ? 'frequency' : 'perspective';
  if (view !== shown) {
    shown = view;
    caption.textContent = CAPTIONS[view];
    applyFrustum();
    for (const button of viewButtons) button.setAttribute('aria-pressed', String(button.dataset.view === view));
  }

  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
}

let pending = false;
function requestRender() {
  if (pending || animation !== null) return;
  pending = true;
  requestAnimationFrame(() => { pending = false; render(); });
}
controls.addEventListener('change', requestRender);

function resize() {
  const { clientWidth, clientHeight } = stage;
  renderer.setSize(clientWidth, clientHeight, false);
  labelRenderer.setSize(clientWidth, clientHeight);
  for (const material of materials) material.resolution.set(clientWidth, clientHeight);
  applyFrustum();
  requestRender();
}
new ResizeObserver(resize).observe(stage);

place(DIRECTIONS.perspective);
resize();
halfHeight = fit(DIRECTIONS.perspective);
applyFrustum();
rebuild();
