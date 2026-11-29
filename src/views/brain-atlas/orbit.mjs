// Trackball-style orbit around a centre: drag turns the camera around its own
// up and right axes (no gimbal lock at the poles), wheel zooms, and an optional
// slow spin turns around the anatomical up axis.
import { Quaternion, Vector3 } from 'three';

/**
 * @param {import('three').PerspectiveCamera} camera @param {HTMLElement} element
 * @param {{ onChange: () => void, onClick: (x: number, y: number) => void }} handlers
 */
export function createOrbit(camera, element, { onChange, onClick }) {
  const centre = new Vector3();
  const spinAxis = new Vector3(0, 0, 1);
  let start = /** @type {{ x: number, y: number, moved: boolean } | null} */ (null);
  let last = { x: 0, y: 0 };
  const q = new Quaternion();
  const axis = new Vector3();

  /** @param {Vector3} around @param {number} angle */
  function turn(around, angle) {
    q.setFromAxisAngle(around, angle);
    camera.position.sub(centre).applyQuaternion(q).add(centre);
    camera.up.applyQuaternion(q);
    camera.lookAt(centre);
  }

  element.addEventListener('pointerdown', event => {
    start = { x: event.clientX, y: event.clientY, moved: false };
    last = { x: event.clientX, y: event.clientY };
    element.setPointerCapture(event.pointerId);
  });
  element.addEventListener('pointermove', event => {
    if (!start) return;
    const dx = event.clientX - last.x;
    const dy = event.clientY - last.y;
    last = { x: event.clientX, y: event.clientY };
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) start.moved = true;
    if (!start.moved) return;
    turn(camera.up, -dx * 0.008);
    axis.subVectors(camera.position, centre).cross(camera.up).normalize();
    turn(axis, -dy * 0.008);
    onChange();
  });
  const end = (/** @type {PointerEvent} */ event) => {
    if (start && !start.moved && event.type === 'pointerup') {
      const rect = element.getBoundingClientRect();
      onClick((event.clientX - rect.left) / rect.width * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    }
    start = null;
  };
  element.addEventListener('pointerup', end);
  element.addEventListener('pointercancel', end);
  element.addEventListener('wheel', event => {
    event.preventDefault();
    zoom(Math.exp(event.deltaY * 0.001));
  }, { passive: false });

  /** @param {number} factor */
  function zoom(factor) {
    const offset = camera.position.clone().sub(centre);
    const length = Math.min(900, Math.max(120, offset.length() * factor));
    camera.position.copy(centre).add(offset.setLength(length));
    onChange();
  }

  return {
    /** Points the camera at `target` from direction `dir` with the given up vector. @param {number[]} dir @param {number[]} up @param {number} distance @param {number[]} [target] */
    set(dir, up, distance, target = [0, 0, 0]) {
      centre.set(target[0], target[1], target[2]);
      camera.position.set(dir[0], dir[1], dir[2]).normalize().multiplyScalar(distance).add(centre);
      camera.up.set(up[0], up[1], up[2]);
      camera.lookAt(centre);
      onChange();
    },
    /** @param {number} angle */
    spin(angle) {
      turn(spinAxis, angle);
    },
    zoom,
  };
}
