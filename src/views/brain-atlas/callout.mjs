// Places a callout box next to an anchor point on the visual and gives the end
// of its leader line. Pure geometry, so tests can check it. Views are
// self-contained, so the history map keeps an identical copy.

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
