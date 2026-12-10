/** @typedef {[number, number]} Coordinate */
/** @typedef {{ points: Coordinate[], closed: boolean }} Sketch */

/**
 * Captures a single stroke in geographic coordinates. Coordinates stay attached
 * to the map after the learner moves it. A second touch cancels the stroke so
 * the map's own pinch handler can take over.
 * @template {Sketch} T
 * @param {HTMLElement} element
 * @param {{
 *   current: () => T | undefined,
 *   coordinate: (event: PointerEvent) => Coordinate | undefined,
 *   update: (sketch: T, complete: boolean) => void,
 * }} options
 */
export function captureStroke(element, { current, coordinate, update }) {
  /** @type {{ sketch: T, pointer: number, x: number, y: number } | undefined} */
  let active;

  function cancel() {
    if (!active) return;
    const { sketch, pointer } = active;
    active = undefined;
    if (element.hasPointerCapture(pointer)) element.releasePointerCapture(pointer);
    sketch.points = [];
    if (current() === sketch) update(sketch, false);
  }

  element.addEventListener('pointerdown', event => {
    const sketch = current();
    if (!sketch || event.button || (event.target instanceof Element && event.target.closest('button'))) return;
    if (active) {
      if (event.pointerType === 'touch') cancel();
      return;
    }
    if (!event.isPrimary) return;
    const at = coordinate(event);
    if (!at) return;
    active = { sketch, pointer: event.pointerId, x: event.clientX, y: event.clientY };
    element.setPointerCapture(event.pointerId);
    sketch.points = [at];
    update(sketch, false);
  });

  element.addEventListener('pointermove', event => {
    if (!active || active.pointer !== event.pointerId || current() !== active.sketch) return;
    if (Math.hypot(event.clientX - active.x, event.clientY - active.y) < 3) return;
    const at = coordinate(event);
    if (!at) return;
    active.x = event.clientX;
    active.y = event.clientY;
    active.sketch.points.push(at);
    update(active.sketch, false);
  });

  element.addEventListener('pointerup', event => {
    if (!active || active.pointer !== event.pointerId) return;
    const { sketch } = active;
    active = undefined;
    if (current() !== sketch) return;
    const complete = sketch.points.length >= (sketch.closed ? 6 : 3);
    if (!complete) sketch.points = [];
    update(sketch, complete);
  });

  /** @param {PointerEvent} event */
  const interrupt = event => { if (active?.pointer === event.pointerId) cancel(); };
  element.addEventListener('pointercancel', interrupt);
  element.addEventListener('lostpointercapture', interrupt);
  return { cancel };
}
