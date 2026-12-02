// Lays out the stop pins on the timeline: two lanes, above and below the
// track, with every pin as close to its year as the others allow. A slanted
// stem joins a moved pin to its year. When a lane cannot hold its pins, the
// closest neighbours merge into a cluster pin. Pure, so tests can check it.

/**
 * @typedef {'above' | 'below'} Lane
 * @typedef {{ stops: number[], lane: Lane, x: number, anchor: number }} Pin
 *   `stops` holds one stop index, or several for a cluster. `x` is the pin's
 *   centre and `anchor` the mean position of its years.
 */

/**
 * Places pins of `size` px for stops at `anchors` (px along a track `width`
 * wide). Lanes alternate where that spreads pins out; within a lane, pins keep
 * `gap` px apart and stay inside the track.
 * @param {number[]} anchors @param {{ width: number, size: number, gap?: number }} options
 * @returns {Pin[]}
 */
export function layoutPins(anchors, { width, size, gap = 3 }) {
  const step = size + gap;
  const capacity = Math.max(1, Math.floor((width + gap) / step));
  const centre = (/** @type {number[]} */ group) => group.reduce((sum, i) => sum + anchors[i], 0) / group.length;
  /** @type {number[][]} */
  const groups = anchors.map((x, i) => i).sort((a, b) => anchors[a] - anchors[b] || a - b).map(i => [i]);
  // More pins than both lanes hold: merge the neighbours whose years are closest.
  while (groups.length > 2 * capacity) {
    let best = 0;
    for (let g = 1; g < groups.length - 1; g++) {
      if (centre(groups[g + 1]) - centre(groups[g]) < centre(groups[best + 1]) - centre(groups[best])) best = g;
    }
    groups.splice(best, 2, [...groups[best], ...groups[best + 1]]);
  }
  /** @type {Record<Lane, number[][]>} */
  const lanes = { above: [], below: [] };
  /** @type {Record<Lane, number>} */
  const end = { above: -Infinity, below: -Infinity };
  for (const group of groups) {
    // The lane with the most room; above wins a tie, so sparse pins read first.
    let lane = /** @type {Lane} */ (end.above <= end.below ? 'above' : 'below');
    const other = lane === 'above' ? 'below' : 'above';
    if (lanes[lane].length >= capacity) lane = other;
    lanes[lane].push(group);
    end[lane] = Math.max(end[lane] + step, centre(group));
  }
  return /** @type {Lane[]} */ (['above', 'below']).flatMap(lane => {
    const xs = spread(lanes[lane].map(centre), step, size / 2, width - size / 2);
    return lanes[lane].map((stops, g) => ({ stops, lane, x: xs[g], anchor: centre(stops) }));
  });
}

/**
 * Positions as close to `wanted` (sorted) as possible, at least `step` apart
 * and inside [lo, hi]: blocks of touching pins centre on their mean wish.
 * @param {number[]} wanted @param {number} step @param {number} lo @param {number} hi
 */
export function spread(wanted, step, lo, hi) {
  /** @type {{ first: number, count: number, sum: number, start: number }[]} */
  const blocks = [];
  const place = (/** @type {typeof blocks[number]} */ block) => {
    const ideal = block.sum / block.count - (block.count - 1) * step / 2;
    block.start = Math.max(lo, Math.min(hi - (block.count - 1) * step, ideal));
  };
  wanted.forEach((x, i) => {
    // Each pin wishes for its own spot; within a block, pin k sits k steps in.
    const block = { first: i, count: 1, sum: x, start: x };
    place(block);
    blocks.push(block);
    while (blocks.length > 1) {
      const last = blocks[blocks.length - 1];
      const before = blocks[blocks.length - 2];
      if (before.start + before.count * step <= last.start + 1e-9) break;
      before.sum += last.sum;
      before.count += last.count;
      blocks.pop();
      place(before);
    }
  });
  return blocks.flatMap(block => Array.from({ length: block.count }, (_, k) => block.start + k * step));
}

/**
 * The pin a click at `x` in `lane` means: the nearest one, so even tightly
 * packed pins split the lane between them and each stays easy to hit.
 * @param {Pin[]} pins @param {number} x @param {Lane} lane @returns {Pin | undefined}
 */
export function nearestPin(pins, x, lane) {
  let best;
  for (const pin of pins) {
    if (pin.lane === lane && (!best || Math.abs(pin.x - x) < Math.abs(best.x - x))) best = pin;
  }
  return best;
}
