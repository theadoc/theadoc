// The 3D brain: the target in orange, anchors (ventricles, corpus callosum,
// brainstem) as translucent landmarks, and cortex plus cerebellum as a glass
// shell. Renders on demand; picking happens on click only. A tracker follows a
// region on screen for its label, with the side and leader point locked so the
// label moves continuously while the model turns.
import {
  BufferAttribute, BufferGeometry, Color, DirectionalLight, FrontSide, HemisphereLight, Mesh, MeshStandardMaterial,
  PerspectiveCamera, Raycaster, Scene, ShaderMaterial, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { partOf } from './atlas.mjs';
import { createOrbit } from './orbit.mjs';

/**
 * @typedef {import('./questions.mjs').Region & { mesh?: import('./atlas.mjs').PartRange[] }} AtlasRegion
 * @typedef {{ dir: number[], up: number[], hemi: string, fade: string[] }} View
 * @typedef {{ highlight?: string[], contrast?: string[], candidates?: string[], anchors?: boolean, view: View,
 *   spin?: boolean }} Scene3D
 * @typedef {{ centre: [number, number], points: [number, number][], target: [number, number] }} Tracked
 */

export const COLORS = { target: '#ff8a3d', contrast: '#b98cff', correct: '#3fbf6a', wrong: '#5d626b' };
const ANCHOR_COLORS = { ventricle: '#4f9fe0', 'corpus-callosum': '#e9e2cf', brainstem: '#a08f84' };
const CANDIDATE_TINTS = ['#7fb3a5', '#c9a86a', '#a58cc7', '#8fb0d6', '#d08f8f', '#9fc47f', '#c7c27a'];
const SHELL = new Set(['cortex', 'cerebellum']);
const DISTANCE = 360;
/** Vertical field of view, in degrees, and the least horizontal one. */
const FOV = 30;
const MIN_ACROSS = 36;
/** Idle spin, in radians per second: one turn takes about three and a half minutes. */
const SPIN_SPEED = 0.03;
/** A label moves to the other hemisphere only when that side is this much nearer the camera… */
const SIDE_SWITCH_RATIO = 0.85;
/** …for this long, in seconds. */
const SIDE_SWITCH_DELAY = 0.5;

/** True when the browser can give us a WebGL 2 context. */
export function hasWebGL() {
  try {
    return Boolean(document.createElement('canvas').getContext('webgl2'));
  } catch {
    return false;
  }
}

/** @param {string} id */
function anchorColor(id) {
  if (id.includes('ventricle') || id === 'aqueduct-of-midbrain') return ANCHOR_COLORS.ventricle;
  if (id === 'corpus-callosum') return ANCHOR_COLORS['corpus-callosum'];
  return ANCHOR_COLORS.brainstem;
}

function glassMaterial() {
  return new ShaderMaterial({
    uniforms: { color: { value: new Color('#c9d2de') }, strength: { value: 0.17 } },
    vertexShader: `
      varying vec3 vN; varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal); vV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 color; uniform float strength;
      varying vec3 vN; varying vec3 vV;
      void main() {
        float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
        gl_FragColor = vec4(color, clamp(strength * (0.05 + 1.1 * f), 0.0, 1.0));
      }`,
    transparent: true, depthWrite: false, side: FrontSide,
  });
}

/**
 * @param {HTMLElement} container
 * @param {{ regions: AtlasRegion[], anchors: string[] }} atlas @param {ReturnType<typeof import('./atlas.mjs').decodeMesh>} mesh
 * @param {{ onPick: (region: string) => void, onFrame?: (seconds: number) => void, onInteract?: () => void, reducedMotion: boolean }} options
 */
export function createViewer(container, atlas, mesh, { onPick, onFrame, onInteract, reducedMotion }) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  container.append(renderer.domElement);
  // Focusable, so the keys turn, pan, zoom and reset it too.
  renderer.domElement.tabIndex = 0;
  renderer.domElement.setAttribute('role', 'img');
  renderer.domElement.setAttribute('aria-label', container.getAttribute('aria-label') ?? '3D brain model');
  container.removeAttribute('aria-label');
  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 10, 2000);
  scene.add(new HemisphereLight(0xffffff, 0x3a3d44, 1.6));
  const key = new DirectionalLight(0xffffff, 1.7);
  key.position.set(0.6, 1, 1.5);
  camera.add(key);
  scene.add(camera);

  const glass = glassMaterial();
  const target = new MeshStandardMaterial({ color: COLORS.target, emissive: '#5a2200', roughness: 0.45 });
  const contrast = new MeshStandardMaterial({ color: COLORS.contrast, emissive: '#2a1450', roughness: 0.45 });
  const correct = new MeshStandardMaterial({ color: COLORS.correct, emissive: '#0d3a1c', roughness: 0.45 });
  const wrong = new MeshStandardMaterial({ color: COLORS.wrong, roughness: 0.8, transparent: true, opacity: 0.55 });
  const tints = CANDIDATE_TINTS.map(color => new MeshStandardMaterial({ color, roughness: 0.6 }));
  /** @type {Map<string, MeshStandardMaterial>} */
  const anchorMats = new Map();
  const anchors = new Set(atlas.anchors);
  const byId = new Map(atlas.regions.map(region => [region.id, region]));

  /** @type {Map<string, Mesh[]>} */
  const meshes = new Map();
  for (const region of atlas.regions) {
    if (!region.mesh) continue;
    const list = [];
    for (const range of region.mesh) {
      const part = partOf(mesh, range);
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(part.positions, 3));
      geometry.setIndex(new BufferAttribute(part.indices, 1));
      geometry.computeVertexNormals();
      const m = new Mesh(geometry, glass);
      m.userData = { region: region.id, side: range.side };
      m.visible = false;
      scene.add(m);
      list.push(m);
    }
    meshes.set(region.id, list);
  }

  /** Leaf regions with geometry behind an id (composites expand to their members). @param {string} id @returns {string[]} */
  const expand = id => byId.get(id)?.members ?? [id];

  let needsRender = true;
  let spinning = false;
  /** @type {Mesh[]} */
  let pickable = [];
  const raycaster = new Raycaster();
  const orbit = createOrbit(camera, renderer.domElement, {
    onChange: () => { needsRender = true; },
    onClick: (x, y) => {
      if (!pickable.length) return false;
      raycaster.setFromCamera(new Vector2(x, y), camera);
      const hit = raycaster.intersectObjects(pickable, false)[0];
      if (hit) onPick(hit.object.userData.region);
      return Boolean(hit);
    },
    // Taking hold of the model stops its idle spin.
    onStart: () => { spinning = false; onInteract?.(); },
  });

  // Cached so per-frame projection never reads layout.
  let width = 0;
  let height = 0;
  const resize = () => {
    ({ width, height } = container.getBoundingClientRect());
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // On tall, narrow stages (phones) widen the view so the whole brain still fits across.
    camera.fov = Math.max(FOV, 2 * Math.atan(Math.tan(MIN_ACROSS * Math.PI / 360) / camera.aspect) * 180 / Math.PI);
    camera.updateProjectionMatrix();
    needsRender = true;
  };
  new ResizeObserver(resize).observe(container);
  resize();

  let last = 0;
  const loop = (/** @type {number} */ now) => {
    // Time-based, so the spin is equally slow at any refresh rate; long gaps (hidden tab) do not jump.
    const seconds = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    if (spinning) {
      orbit.spin(SPIN_SPEED * seconds);
      needsRender = true;
    }
    if (needsRender) {
      renderer.render(scene, camera);
      needsRender = false;
    }
    onFrame?.(seconds);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  /** @param {Scene3D} spec */
  function show(spec) {
    const highlight = new Set((spec.highlight ?? []).flatMap(expand));
    const contrastSet = new Set((spec.contrast ?? []).flatMap(expand));
    const candidates = spec.candidates ?? [];
    /** @type {Map<string, MeshStandardMaterial>} */
    const candidateMat = new Map();
    candidates.forEach((id, i) => expand(id).forEach(leaf => candidateMat.set(leaf, tints[i % tints.length])));
    const fade = new Set(spec.view.hemi === 'both' ? spec.view.fade : []);
    const hemi = spec.view.hemi;
    pickable = [];
    for (const [id, list] of meshes) {
      const region = /** @type {AtlasRegion} */ (byId.get(id));
      for (const m of list) {
        const side = m.userData.side;
        const sideHidden = (hemi === 'left' && side === 'right') || (hemi === 'right' && side === 'left');
        /** @type {import('three').Material | null} */
        let material = null;
        let order = 0;
        if (highlight.has(id)) material = target;
        else if (contrastSet.has(id)) material = contrast;
        else if (candidateMat.has(id)) material = /** @type {MeshStandardMaterial} */ (candidateMat.get(id));
        else if (spec.anchors && anchors.has(id)) {
          const color = anchorColor(id);
          if (!anchorMats.has(color)) {
            anchorMats.set(color, new MeshStandardMaterial({ color, roughness: 0.7, transparent: true, opacity: 0.45, depthWrite: false }));
          }
          material = /** @type {MeshStandardMaterial} */ (anchorMats.get(color));
          order = 1;
        } else if (SHELL.has(region.category) && !fade.has(id)) {
          material = glass;
          order = 2;
        }
        m.visible = Boolean(material) && !(sideHidden && !highlight.has(id));
        if (material) m.material = material;
        m.renderOrder = order;
        if (m.visible && (candidateMat.has(id) || highlight.has(id) || contrastSet.has(id))) pickable.push(m);
      }
    }
    const up = Math.abs(spec.view.dir[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1];
    orbit.set(spec.view.dir, spec.view.up ?? up, DISTANCE);
    spinning = Boolean(spec.spin) && !reducedMotion;
    needsRender = true;
  }

  /** Per region and side: its centre and up to 400 of its vertices, for placing callouts. @type {Map<string, { centre: Vector3, sample: Vector3[] }>} */
  const outlines = new Map();
  /** @param {string} key @param {Mesh[]} list */
  const outlineOf = (key, list) => {
    if (!outlines.has(key)) {
      const centre = new Vector3();
      let count = 0;
      for (const m of list) {
        if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
        centre.add(/** @type {import('three').Sphere} */ (m.geometry.boundingSphere).center);
        count += m.geometry.getAttribute('position').count;
      }
      centre.divideScalar(list.length);
      const step = Math.max(1, Math.floor(count / 400));
      /** @type {Vector3[]} */
      const sample = [];
      let i = 0;
      for (const m of list) {
        const position = m.geometry.getAttribute('position');
        for (let j = 0; j < position.count; j++, i++) if (i % step === 0) sample.push(new Vector3().fromBufferAttribute(position, j));
      }
      outlines.set(key, { centre, sample });
    }
    return /** @type {{ centre: Vector3, sample: Vector3[] }} */ (outlines.get(key));
  };

  const v = new Vector3();
  /** CSS px within the container, or null off screen. @param {Vector3} p @returns {[number, number] | null} */
  const toScreen = p => {
    v.copy(p).project(camera);
    return Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2 || v.z > 1 ? null : [(v.x + 1) / 2 * width, (1 - v.y) / 2 * height];
  };

  /**
   * Follows a region on screen for its label. The side (hemisphere) shown is
   * the one nearer the camera, switched only after the other side has been
   * clearly nearer for a moment, and the leader ends on one fixed vertex of it,
   * so everything returned moves continuously as the model turns.
   * @param {string[]} ids
   */
  function track(ids) {
    /** @type {Map<string, Mesh[]>} */
    const sides = new Map();
    for (const leaf of ids.flatMap(expand)) {
      for (const m of meshes.get(leaf) ?? []) {
        if (!m.visible) continue;
        const side = m.userData.side ?? 'mid';
        sides.set(side, [...(sides.get(side) ?? []), m]);
      }
    }
    const outlinesBySide = [...sides].map(([side, list]) => outlineOf(`${ids.join(',')}|${side}`, list));
    const nearestSide = () => outlinesBySide.reduce((best, o) => (
      o.centre.distanceTo(camera.position) < best.centre.distanceTo(camera.position) ? o : best), outlinesBySide[0]);
    /** The vertex nearest the centre: on the region itself even when it is C-shaped. @param {{ centre: Vector3, sample: Vector3[] }} o */
    const pointOn = o => o.sample.reduce((best, p) => (p.distanceToSquared(o.centre) < best.distanceToSquared(o.centre) ? p : best), o.sample[0]);
    let current = outlinesBySide.length ? nearestSide() : null;
    let anchor = current ? pointOn(current) : null;
    let pending = 0;
    return {
      /** @param {number} seconds since the last update @returns {Tracked | null} */
      update(seconds) {
        if (!current || !anchor) return null;
        const best = nearestSide();
        if (best !== current && best.centre.distanceTo(camera.position) < SIDE_SWITCH_RATIO * current.centre.distanceTo(camera.position)) {
          pending += seconds;
          if (pending >= SIDE_SWITCH_DELAY) {
            current = best;
            anchor = pointOn(best);
            pending = 0;
          }
        } else pending = 0;
        const centre = toScreen(current.centre);
        const target = toScreen(anchor);
        const points = /** @type {[number, number][]} */ (current.sample.map(p => toScreen(p)).filter(Boolean));
        return centre && target && points.length ? { centre, points, target } : null;
      },
    };
  }

  /**
   * Shows the outcome of a pick on a region: green when right, grey (and no
   * longer pickable) when wrong.
   * @param {string} id @param {'correct' | 'wrong'} outcome
   */
  function mark(id, outcome) {
    const leaves = new Set(expand(id));
    for (const leaf of leaves) for (const m of meshes.get(leaf) ?? []) if (m.visible) m.material = outcome === 'correct' ? correct : wrong;
    if (outcome === 'wrong') pickable = pickable.filter(m => !leaves.has(m.userData.region));
    needsRender = true;
  }

  return {
    show,
    track,
    mark,
    /** @param {boolean} on */
    setSpin(on) { spinning = on && !reducedMotion; },
    /** Zooms in by `factor` (below 1 zooms out). @param {number} factor */
    zoom(factor) { orbit.zoom(factor); },
    /** Back to the view the exercise started with. */
    reset() { orbit.reset(); },
  };
}
