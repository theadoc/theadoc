// Trackball-style orbit around a centre: drag turns the camera around its own
// up and right axes (no gimbal lock at the poles), pinch and wheel zoom,
// two-finger, right-button or shift drags pan, a double tap or click returns
// to the view last set, and the arrow, +/− and 0 keys do the same from the
// keyboard. An optional slow spin turns around the anatomical up axis.
import { Quaternion, Vector3 } from 'three';
import { trackGestures } from './gestures.mjs';

/** Camera distance limits, in model units (mm). */
const NEAREST = 80;
const FARTHEST = 900;
/** How far the centre may be panned from the view's target, in mm. */
const PAN_LIMIT = 110;
/** Radians per px of drag, and per arrow-key press. */
const TURN_PER_PX = 0.008;
const TURN_PER_KEY = 0.12;

/**
 * @param {import('three').PerspectiveCamera} camera @param {HTMLElement} element
 * @param {{ onChange: () => void, onClick: (x: number, y: number) => boolean, onStart?: () => void }} handlers
 *   `onClick` gets normalised device coordinates and returns true when it picked something.
 */
export function createOrbit(camera, element, { onChange, onClick, onStart }) {
  const centre = new Vector3();
  /** Where the last `set` looked, which panning stays near and a reset returns to. */
  const home = { dir: [0, 0, 1], up: [0, 1, 0], distance: 360, target: new Vector3() };
  const spinAxis = new Vector3(0, 0, 1);
  const q = new Quaternion();
  const axis = new Vector3();
  const right = new Vector3();
  const shift = new Vector3();

  /** @param {Vector3} around @param {number} angle */
  function turn(around, angle) {
    q.setFromAxisAngle(around, angle);
    camera.position.sub(centre).applyQuaternion(q).add(centre);
    camera.up.applyQuaternion(q);
    camera.lookAt(centre);
  }

  /** Turns as a drag of (dx, dy) px would. @param {number} dx @param {number} dy */
  function drag(dx, dy) {
    turn(camera.up, -dx * TURN_PER_PX);
    axis.subVectors(camera.position, centre).cross(camera.up).normalize();
    turn(axis, -dy * TURN_PER_PX);
    onChange();
  }

  /** Model units per screen px at the centre's depth. */
  const unitsPerPx = () => {
    const height = element.clientHeight || 1;
    return 2 * camera.position.distanceTo(centre) * Math.tan(camera.fov * Math.PI / 360) / height;
  };

  /** Moves camera and centre so the model follows a drag of (dx, dy) px. @param {number} dx @param {number} dy */
  function pan(dx, dy) {
    const k = unitsPerPx();
    right.subVectors(centre, camera.position).cross(camera.up).normalize();
    shift.copy(right).multiplyScalar(-dx * k).addScaledVector(camera.up, dy * k);
    // Keep the model in reach: the centre stays within PAN_LIMIT of the view's target.
    const next = centre.clone().add(shift);
    const away = next.clone().sub(home.target);
    if (away.length() > PAN_LIMIT) next.copy(home.target).add(away.setLength(PAN_LIMIT));
    shift.subVectors(next, centre);
    centre.add(shift);
    camera.position.add(shift);
    onChange();
  }

  /** Moves the camera closer (factor > 1) or away. @param {number} factor */
  function zoom(factor) {
    const offset = camera.position.clone().sub(centre);
    const length = Math.min(FARTHEST, Math.max(NEAREST, offset.length() / factor));
    camera.position.copy(centre).add(offset.setLength(length));
    onChange();
  }

  /** @param {number[]} dir @param {number[]} up @param {number} distance @param {Vector3} target */
  function look(dir, up, distance, target) {
    centre.copy(target);
    camera.position.set(dir[0], dir[1], dir[2]).normalize().multiplyScalar(distance).add(centre);
    camera.up.set(up[0], up[1], up[2]);
    camera.lookAt(centre);
    onChange();
  }

  const reset = () => look(home.dir, home.up, home.distance, home.target);

  trackGestures(element, {
    start: onStart,
    drag,
    pan,
    zoom: factor => zoom(factor),
    tap: (x, y) => {
      const rect = element.getBoundingClientRect();
      return onClick((x - rect.left) / rect.width * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    },
    doubleTap: reset,
  });

  element.addEventListener('keydown', event => {
    const turns = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const step = turns[/** @type {keyof typeof turns} */ (event.key)];
    if (step && event.shiftKey) pan(-step[0] * 20, -step[1] * 20);
    else if (step) drag(step[0] * TURN_PER_KEY / TURN_PER_PX, step[1] * TURN_PER_KEY / TURN_PER_PX);
    else if (event.key === '+' || event.key === '=') zoom(1.25);
    else if (event.key === '-' || event.key === '_') zoom(0.8);
    else if (event.key === '0' || event.key === 'Home') reset();
    else return;
    event.preventDefault();
    onStart?.();
  });

  return {
    /** Points the camera at `target` from direction `dir` with the given up vector; a reset comes back here. @param {number[]} dir @param {number[]} up @param {number} distance @param {number[]} [target] */
    set(dir, up, distance, target = [0, 0, 0]) {
      Object.assign(home, { dir: [...dir], up: [...up], distance });
      home.target.set(target[0], target[1], target[2]);
      reset();
    },
    /** @param {number} angle */
    spin(angle) {
      turn(spinAxis, angle);
    },
    zoom,
    reset,
  };
}
