// Pointer gestures on one element, as the 3D model and the slices both read
// them: one finger or the left mouse button drags, a right-button or
// shift-drag pans, two fingers pinch and pan together, the wheel (and a
// trackpad pinch, which arrives as a ctrl-wheel) zooms, a tap picks and a
// double tap resets. Taps and double taps are told apart from drags by a
// small movement threshold, and a click that ends a drag is swallowed so it
// cannot pick.

/** Movement in px before a press counts as a drag. */
const SLOP = 6;
/** Two taps this close in time (ms) and space (px) make a double tap. */
const DOUBLE_TAP_MS = 320;
const DOUBLE_TAP_PX = 30;

/**
 * @param {HTMLElement | SVGElement} element
 * @param {{
 *   drag?: (dx: number, dy: number) => void,
 *   pan?: (dx: number, dy: number) => void,
 *   zoom?: (factor: number, x: number, y: number) => void,
 *   tap?: (x: number, y: number) => boolean | void,
 *   doubleTap?: (x: number, y: number) => void,
 *   start?: () => void,
 * }} handlers `zoom` gets a factor above 1 to zoom in, about the point (x, y) in client px; `tap` returns true when it picked something.
 */
export function trackGestures(element, { drag, pan, zoom, tap, doubleTap, start }) {
  /** @type {Map<number, { x: number, y: number }>} */
  const pointers = new Map();
  /** The press that may still turn out to be a tap. @type {{ x: number, y: number } | null} */
  let press = null;
  /** Whether the current one-pointer drag pans instead of turning. */
  let panning = false;
  /** Whether the gesture so far moved (or used two fingers), so its click is no pick. */
  let moved = false;
  let swallowClick = false;
  /** The last tap that picked nothing, for double taps. @type {{ x: number, y: number, t: number } | null} */
  let lastTap = null;
  /** Distance and midpoint of two fingers. @type {{ d: number, x: number, y: number } | null} */
  let pair = null;

  // Captured only once a press turns into a drag: a capture before that would
  // send the click to this element instead of the region under the pointer.
  const capture = (/** @type {number} */ id) => {
    if (!element.hasPointerCapture(id)) { try { element.setPointerCapture(id); } catch { /* already released */ } }
  };
  const twoFingers = () => {
    const [a, b] = [...pointers.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };

  element.addEventListener('pointerdown', event => {
    const e = /** @type {PointerEvent} */ (event);
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      start?.();
      press = { x: e.clientX, y: e.clientY };
      panning = e.button === 2 || e.shiftKey || e.ctrlKey || e.metaKey;
      moved = false;
    } else {
      // A second finger: no tap, and the pair pinches from here.
      press = null;
      moved = true;
      for (const id of pointers.keys()) capture(id);
      if (pointers.size === 2) pair = twoFingers();
    }
  });

  element.addEventListener('pointermove', event => {
    const e = /** @type {PointerEvent} */ (event);
    const was = pointers.get(e.pointerId);
    if (!was) return;
    const now = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, now);
    if (pointers.size >= 2) {
      if (!pair) return;
      const next = twoFingers();
      if (pair.d > 0 && next.d > 0) zoom?.(next.d / pair.d, next.x, next.y);
      pan?.(next.x - pair.x, next.y - pair.y);
      pair = next;
      return;
    }
    if (press && !moved && Math.hypot(now.x - press.x, now.y - press.y) <= SLOP) return;
    // The first move past the threshold carries the whole way from the press.
    const from = press && !moved ? press : was;
    moved = true;
    capture(e.pointerId);
    const dx = now.x - from.x;
    const dy = now.y - from.y;
    if (panning) pan?.(dx, dy);
    else drag?.(dx, dy);
  });

  const end = (/** @type {Event} */ event) => {
    const e = /** @type {PointerEvent} */ (event);
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size === 1) {
      // Back to one finger after a pinch: it turns on from where it is, never taps.
      pair = null;
      panning = false;
      press = null;
      return;
    }
    if (pointers.size) return;
    pair = null;
    swallowClick = moved;
    if (e.type !== 'pointerup' || moved || !press) { press = null; return; }
    press = null;
    const picked = tap?.(e.clientX, e.clientY);
    const t = performance.now();
    if (!picked && lastTap && t - lastTap.t < DOUBLE_TAP_MS && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < DOUBLE_TAP_PX) {
      lastTap = null;
      doubleTap?.(e.clientX, e.clientY);
    } else lastTap = picked ? null : { x: e.clientX, y: e.clientY, t };
  };
  element.addEventListener('pointerup', end);
  element.addEventListener('pointercancel', end);
  element.addEventListener('lostpointercapture', end);

  // A drag that ends over a region must not pick it.
  element.addEventListener('click', event => {
    if (!swallowClick) return;
    swallowClick = false;
    event.stopPropagation();
    event.preventDefault();
  }, true);
  // Right-drag pans, so no context menu.
  element.addEventListener('contextmenu', event => event.preventDefault());

  element.addEventListener('wheel', event => {
    const e = /** @type {WheelEvent} */ (event);
    e.preventDefault();
    start?.();
    // Lines and pages count as about 33 px; a trackpad pinch (ctrl-wheel) has small deltas, so it weighs more.
    const delta = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    zoom?.(Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX, e.clientY);
  }, { passive: false });
}
