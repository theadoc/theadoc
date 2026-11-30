// Places a callout box next to an anchor point on the visual and gives the end
// of its leader line, and keeps it there smoothly while the anchor moves. Pure
// geometry, so tests can check it. Views are self-contained, so the history map
// keeps its own copy of `placeCallout`.

/**
 * @typedef {{ left: number, top: number, right: number, bottom: number }} Rect
 * @typedef {{ x: number, y: number, edge: [number, number], length: number }} Placement
 */

const GAP = 26;

/** @param {Rect} a @param {Rect} b */
const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/**
 * The first spot around `anchor` (or around the `around` box of the thing it
 * marks) where a `w`×`h` box stays inside `bounds` and clear of `avoid`
 * (toolbars, floating panels), and if possible of `prefer` (labels); otherwise
 * the first spot, pushed inside the bounds. `edge` is the box point nearest the anchor.
 * @param {{ anchor: [number, number], around?: Rect, w: number, h: number, bounds: Rect, avoid?: Rect[], prefer?: Rect[], gap?: number }} options
 * @returns {Placement}
 */
export function placeCallout({ anchor: [ax, ay], around, w, h, bounds, avoid = [], prefer = [], gap = GAP }) {
  const r = around ?? { left: ax, right: ax, top: ay, bottom: ay };
  const spots = [
    [ax + gap / 2, r.top - gap - h], [ax - w - gap / 2, r.top - gap - h], [ax + gap / 2, r.bottom + gap], [ax - w - gap / 2, r.bottom + gap],
    [r.right + gap, ay - h / 2], [r.left - w - gap, ay - h / 2],
  ];
  const box = (/** @type {number} */ x, /** @type {number} */ y) => ({ left: x, top: y, right: x + w, bottom: y + h });
  const fits = (/** @type {number} */ x, /** @type {number} */ y) => {
    const b = box(x, y);
    return b.left >= bounds.left && b.top >= bounds.top && b.right <= bounds.right && b.bottom <= bounds.bottom
      && !avoid.some(rect => overlaps(b, rect));
  };
  const clear = (/** @type {number} */ x, /** @type {number} */ y) => fits(x, y) && !prefer.some(rect => overlaps(box(x, y), rect));
  let [x, y] = spots.find(([sx, sy]) => clear(sx, sy)) ?? spots.find(([sx, sy]) => fits(sx, sy)) ?? spots[0];
  if (!fits(x, y)) {
    x = Math.max(bounds.left, Math.min(bounds.right - w, x));
    y = Math.max(bounds.top, Math.min(bounds.bottom - h, y));
    // Still on a panel: slide right of it if there is room.
    for (const rect of avoid) {
      if (overlaps(box(x, y), rect) && rect.right + 8 + w <= bounds.right) x = rect.right + 8;
    }
  }
  /** @type {[number, number]} */
  const edge = [Math.max(x, Math.min(x + w, ax)), Math.max(y, Math.min(y + h, ay))];
  return { x, y, edge, length: Math.hypot(edge[0] - ax, edge[1] - ay) };
}

/**
 * A point `by` px from `from` towards `to`, so a leader can stop short of a label.
 * @param {[number, number]} from @param {[number, number]} to @param {number} by @returns {[number, number]}
 */
export function towards([x0, y0], [x1, y1], by) {
  const length = Math.hypot(x1 - x0, y1 - y0);
  if (!length) return [x0, y0];
  const t = Math.min(1, by / length);
  return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
}

/**
 * The point nearest a box (inside it counts as distance 0), or undefined for no points.
 * @param {[number, number][]} points @param {Rect} box @returns {[number, number] | undefined}
 */
export function nearestTo(points, box) {
  const gap = (/** @type {[number, number]} */ [x, y]) => Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom));
  let best;
  let distance = Infinity;
  for (const point of points) {
    const d = gap(point);
    if (d < distance) { distance = d; best = point; }
  }
  return best;
}

/**
 * Moves `current` towards `target` by exponential damping with time constant
 * `tau` (seconds), independent of the frame rate.
 * @param {number} current @param {number} target @param {number} seconds @param {number} tau
 */
export const damp = (current, target, seconds, tau) => current + (target - current) * (1 - Math.exp(-seconds / tau));

/**
 * Keeps a callout next to a moving anchor without jumps. The box keeps its
 * offset from the anchor while that spot still fits (inside the bounds, clear of
 * `avoid`, not on the region's own outline); only then is a new spot chosen with
 * `placeCallout`. Only the offset is damped: the box follows the anchor exactly
 * as it moves and glides only when it changes spot. The first step after
 * `reset` is exact.
 * @param {{ tau?: number }} [options]
 */
export function createFollower({ tau = 0.12 } = {}) {
  /** The wanted offset of the box from the anchor. @type {[number, number] | null} */
  let offset = null;
  /** The offset shown, easing towards the wanted one. @type {[number, number] | null} */
  let shown = null;
  return {
    /** Forgets the spot and the shown offset, for a new region. */
    reset() { offset = null; shown = null; },
    /** Chooses a new spot on the next step, gliding there (after a resize or zoom). */
    replace() { offset = null; },
    /**
     * @param {{ anchor: [number, number], around: Rect, w: number, h: number, bounds: Rect, avoid?: Rect[], seconds: number }} frame
     * @returns {{ x: number, y: number }}
     */
    step({ anchor, around, w, h, bounds, avoid = [], seconds }) {
      const box = (/** @type {[number, number]} */ o) => ({ left: anchor[0] + o[0], top: anchor[1] + o[1], right: anchor[0] + o[0] + w, bottom: anchor[1] + o[1] + h });
      const inset = { left: around.left + GAP / 2, top: around.top + GAP / 2, right: around.right - GAP / 2, bottom: around.bottom - GAP / 2 };
      const valid = (/** @type {Rect} */ b) => b.left >= bounds.left && b.top >= bounds.top && b.right <= bounds.right && b.bottom <= bounds.bottom
        && !avoid.some(rect => overlaps(b, rect)) && !overlaps(b, inset);
      if (!offset || !valid(box(offset))) {
        const { x, y } = placeCallout({ anchor, around, w, h, bounds, avoid, prefer: [around] });
        /** @type {[number, number]} */
        const next = [x - anchor[0], y - anchor[1]];
        // When no spot fits, keep the old one rather than hop between bad ones every frame.
        if (!offset || valid(box(next))) offset = next;
      }
      const wanted = offset;
      shown = shown && seconds > 0
        ? [damp(shown[0], wanted[0], seconds, tau), damp(shown[1], wanted[1], seconds, tau)]
        : [wanted[0], wanted[1]];
      // Never leave the stage, even when the kept spot no longer fits.
      return {
        x: Math.max(bounds.left, Math.min(bounds.right - w, anchor[0] + shown[0])),
        y: Math.max(bounds.top, Math.min(bounds.bottom - h, anchor[1] + shown[1])),
      };
    },
  };
}
