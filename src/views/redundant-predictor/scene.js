/** The 3D stage: the students with the fitted plane, or the error bowl over b₁ and b₂. */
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
import { BOWL_TOP, COLORS, LOW, N, R, SPAN, extra, intercept, store } from './model.js';

/** @typedef {'data' | 'bowl'} Mode */

const MID = LOW + SPAN / 2;

/** @returns {boolean} */
function hasWebGL() {
  try { return Boolean(document.createElement('canvas').getContext('webgl2')); } catch { return false; }
}

/** @param {HTMLElement} stage */
export function createScene(stage) {
  if (!hasWebGL()) return null;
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
  /** @param {Scene} scene @param {(a: number, b: number) => number[]} at */
  const floorGrid = (scene, at) => {
    const grid = [];
    for (let t = -R; t <= R; t++) grid.push(...at(t, -R), ...at(t, R), ...at(-R, t), ...at(R, t));
    scene.add(segments(grid, '#c3ccd8', 0.8));
  };
  const makeLabels = () => {
    const labels = new CSS2DRenderer();
    labels.domElement.className = 'labels';
    stage.append(labels.domElement);
    return labels;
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

  // Students: hours along X, cups along −Z (away from the viewer), score up.
  const dataScene = new Scene();
  /** @param {number} a @param {number} b @param {number} c */
  const at = (a, b, c) => [a, c, -b];
  floorGrid(dataScene, (a, b) => at(a, b, -R));
  dataScene.add(segments([...at(-R, R, -R), ...at(-R, R, R)], '#52606d', 1));
  label(dataScene, 'hours studied', at(R + 0.5, 0, -R));
  label(dataScene, 'cups of coffee', at(0, R + 0.5, -R));
  label(dataScene, 'exam score', at(-R, R, R + 0.5));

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
  // The spread of the shadows: an ellipse two standard deviations wide, and its axes, the eigenvectors, as arrows.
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

  const labelRenderers = { data: makeLabels(), bowl: makeLabels() };
  const scenes = { data: dataScene, bowl: bowlScene };
  /** @type {Mode | null} */
  let mode = 'data';

  function refit() {
    const { data, x2, fit } = store;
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
      shaft.userData.long = lengths[i] > 0.3;
      shaft.geometry.setPositions([...at(m1, m2, -R + 0.03), ...tip]);
      head.position.fromArray(tip);
      head.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(...at(u, v, 0)).normalize());
    });

    /** @type {number[]} */
    const positions = [];
    for (let i = 0; i <= CELLS; i++) for (let j = 0; j <= CELLS; j++) {
      const b1 = LOW + (j / CELLS) * SPAN, b2 = LOW + (i / CELLS) * SPAN;
      positions.push(...bowlAt(b1, b2, extra(b1, b2)));
    }
    surfaceGeometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    surfaceGeometry.computeVertexNormals();
    /** @param {number} i @param {number} j */
    const vertex = (i, j) => positions.slice((i * (CELLS + 1) + j) * 3, (i * (CELLS + 1) + j) * 3 + 3);
    const grid = [];
    for (let line = 0; line <= CELLS; line += 4) for (let step = 0; step < CELLS; step++) {
      grid.push(...vertex(line, step), ...vertex(line, step + 1), ...vertex(step, line), ...vertex(step + 1, line));
    }
    setSegments(surfaceGrid, grid);
    // The tilt charts' curves: the bowl cut along each eigenvector through its lowest point.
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
  }

  function update() {
    const { data, x2, coefficients } = store;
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
  }

  /** Show one scene, or none. @param {Mode | null} next @param {{ arrows?: boolean }} [options] eigenvector arrows on the floor */
  function show(next, { arrows: withArrows = false } = {}) {
    mode = next;
    renderer.domElement.hidden = !mode;
    renderer.domElement.setAttribute('aria-label', mode === 'bowl'
      ? 'The squared error as a surface over b₁ and b₂'
      : 'Students as points: hours studied and cups of coffee on the floor, exam score as height, with the fitted plane');
    labelRenderers.data.domElement.hidden = mode !== 'data';
    labelRenderers.bowl.domElement.hidden = mode !== 'bowl';
    spread.visible = withArrows;
    for (const { shaft, head } of arrows) shaft.visible = head.visible = withArrows && shaft.userData.long;
    if (mode) resize();
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = stage;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    labelRenderers.data.setSize(width, height);
    labelRenderers.bowl.setSize(width, height);
    for (const material of fatMaterials) material.resolution.set(width, height);
    // Fit the box below the tab bar.
    const share = Math.min(0.3, 64 / height);
    const fits = 1.8 * R;
    const half = Math.max(fits, (fits * height * (1 - share)) / width);
    const total = (2 * half) / (1 - share);
    camera.bottom = -half;
    camera.top = total - half;
    camera.left = (-total * width) / height / 2;
    camera.right = (total * width) / height / 2;
    camera.updateProjectionMatrix();
    requestRender();
  }

  let pending = false;
  function requestRender() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      if (!mode) return;
      renderer.render(scenes[mode], camera);
      labelRenderers[mode].render(scenes[mode], camera);
    });
  }
  controls.addEventListener('change', requestRender);
  new ResizeObserver(resize).observe(stage);

  return { refit, update, show };
}
