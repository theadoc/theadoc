// Places the name labels of crosshairs on the map. Each label sits at the end
// of a short leader line, in whichever of a ring of spots overlaps the other
// labels and crosshairs least. A label prefers the spot it had last time, so
// labels keep their side of the crosshair while the map moves, and only step
// aside when crowded. Pure, so tests can check it.

/**
 * @typedef {{ left: number, top: number, right: number, bottom: number }} Rect
 * @typedef {{ id: string, x: number, y: number, w: number, h: number }} Item
 *   A crosshair at (x, y) with a label box of w×h px.
 * @typedef {{ x: number, y: number, dx: number, dy: number, edge: [number, number] }} Placement
 *   The label box's top left corner, the same relative to the crosshair, and
 *   the box point nearest the crosshair.
 */

/** Leader lengths in px, shortest first. */
const LEADS = [14, 30, 52];
/** Directions in degrees, clockwise from east, upper right first. */
const ANGLES = [-35, 35, -145, 145, 0, 180, -90, 90];
/** Half the size of the area a crosshair keeps clear. */
const MARK = 9;

/** Area two boxes share. @param {Rect} a @param {Rect} b */
const shared = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
  * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/** Area of a box outside the bounds. @param {Rect} box @param {Rect} bounds */
const outside = (box, bounds) => (box.right - box.left) * (box.bottom - box.top) - shared(box, bounds);

/** The w×h box at `lead` px from (x, y) in direction `degrees`. @returns {Rect} */
function boxAt(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ w, /** @type {number} */ h,
  /** @type {number} */ degrees, /** @type {number} */ lead) {
  const rad = degrees * Math.PI / 180;
  const [dx, dy] = [Math.cos(rad), Math.sin(rad)];
  // Push the box off the end of the leader along each axis it points to.
  const cx = x + dx * lead + (dx > 0.3 ? w / 2 : dx < -0.3 ? -w / 2 : 0);
  const cy = y + dy * lead + (dy > 0.3 ? h / 2 : dy < -0.3 ? -h / 2 : 0);
  return { left: cx - w / 2, top: cy - h / 2, right: cx + w / 2, bottom: cy + h / 2 };
}

/**
 * @param {Item[]} items
 * @param {{ bounds: Rect, previous?: Map<string, Placement>, avoid?: Rect[] }} options
 *   `avoid` lists further areas to keep clear, such as other marks.
 * @returns {Map<string, Placement>}
 */
export function layoutLabels(items, { bounds, previous = new Map(), avoid = [] }) {
  const marks = [...items.map(({ x, y }) => ({ left: x - MARK, top: y - MARK, right: x + MARK, bottom: y + MARK })), ...avoid];
  /** @type {Rect[]} */
  const placed = [];
  /** @type {Map<string, Placement>} */
  const out = new Map();
  // Crowded crosshairs choose first, so they get the best spots.
  const crowd = (/** @type {Item} */ item) => items.filter(other => Math.hypot(other.x - item.x, other.y - item.y) < 90).length;
  const order = [...items].sort((a, b) => crowd(b) - crowd(a) || a.x - b.x || a.id.localeCompare(b.id));
  for (const { id, x, y, w, h } of order) {
    const before = previous.get(id);
    let best;
    let bestCost = Infinity;
    for (const lead of LEADS) {
      for (const [i, degrees] of ANGLES.entries()) {
        const box = boxAt(x, y, w, h, degrees, lead);
        let cost = lead * 0.4 + i * 0.5;
        for (const other of placed) cost += shared(box, other) * 4;
        for (const mark of marks) cost += shared(box, mark) * 6;
        cost += outside(box, bounds) * 8;
        if (before) cost += Math.hypot(box.left - x - before.dx, box.top - y - before.dy) * 0.25;
        if (cost < bestCost) { bestCost = cost; best = box; }
      }
    }
    const box = /** @type {Rect} */ (best);
    placed.push(box);
    out.set(id, {
      x: box.left, y: box.top, dx: box.left - x, dy: box.top - y,
      edge: [Math.max(box.left, Math.min(box.right, x)), Math.max(box.top, Math.min(box.bottom, y))],
    });
  }
  return out;
}

/** Whether any two placed labels overlap. @param {Map<string, Placement>} placements @param {Item[]} items */
export function anyOverlap(placements, items) {
  const boxes = items.map(({ id, w, h }) => {
    const { x, y } = /** @type {Placement} */ (placements.get(id));
    return { left: x, top: y, right: x + w, bottom: y + h };
  });
  return boxes.some((a, i) => boxes.some((b, j) => j > i && shared(a, b) > 0));
}
