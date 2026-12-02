// Pure geometry for vague history shapes. Anchors are [longitude, latitude].
// A smooth curve runs through the anchors as cubic Béziers (uniform
// Catmull-Rom), and everything downstream works on flattened polylines.

export const RING_POINTS = 128;
export const SPLIT_YEARS = 5;
export const EARTH_KM = 6371;

/** @typedef {number[]} Point @typedef {[number, Point[]]} Frame */

/** Cubic Bézier segments [p0, c1, c2, p1] through the anchors. @param {Point[]} anchors @param {boolean} closed @returns {Point[][]} */
export function bezierSegments(anchors, closed) {
  const count = anchors.length;
  const at = (/** @type {number} */ i) => closed ? anchors[(i + count) % count] : anchors[Math.max(0, Math.min(count - 1, i))];
  const segments = [];
  for (let i = 0; i < (closed ? count : count - 1); i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    segments.push([
      p1,
      [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6],
      [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6],
      p2,
    ]);
  }
  return segments;
}

/** @param {Point[][]} segments @param {number} steps @returns {Point[]} */
export function flatten(segments, steps = 12) {
  /** @type {Point[]} */
  const points = segments.length ? [segments[0][0]] : [];
  for (const [p0, c1, c2, p1] of segments) {
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const u = 1 - t;
      const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
      points.push([a * p0[0] + b * c1[0] + c * c2[0] + d * p1[0], a * p0[1] + b * c1[1] + c * c2[1] + d * p1[1]]);
    }
  }
  return points;
}

/** A smooth polyline through anchors. Closed rings repeat their first point last. @param {Point[]} anchors @param {boolean} closed */
export function smooth(anchors, closed) {
  return flatten(bezierSegments(anchors, closed));
}

const distance2 = (/** @type {Point} */ a, /** @type {Point} */ b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

/** n points evenly spaced along a polyline (planar in degrees). Closed rings get n distinct points. @param {Point[]} points @param {number} n @param {boolean} closed @returns {Point[]} */
export function resample(points, n, closed) {
  const path = closed && distance2(points[0], points[points.length - 1]) > 0 ? [...points, points[0]] : points;
  const lengths = [0];
  for (let i = 1; i < path.length; i++) lengths.push(lengths[i - 1] + Math.sqrt(distance2(path[i - 1], path[i])));
  const total = lengths[lengths.length - 1];
  /** @type {Point[]} */
  const out = [];
  const samples = closed ? n : n - 1;
  let j = 1;
  for (let k = 0; k < n; k++) {
    const target = total * k / samples;
    while (j < path.length - 1 && lengths[j] < target) j++;
    const span = lengths[j] - lengths[j - 1] || 1;
    const t = Math.min(1, Math.max(0, (target - lengths[j - 1]) / span));
    out.push([path[j - 1][0] + (path[j][0] - path[j - 1][0]) * t, path[j - 1][1] + (path[j][1] - path[j - 1][1]) * t]);
  }
  return out;
}

export const signedArea = (/** @type {Point[]} */ ring) => ring.reduce((sum, [x0, y0], i) => {
  const [x1, y1] = ring[(i + 1) % ring.length];
  return sum + x0 * y1 - x1 * y0;
}, 0) / 2;

/** Rotates and orients `ring` so it morphs into `reference` without twisting. @param {Point[]} ring @param {Point[]} reference */
export function align(ring, reference) {
  const oriented = Math.sign(signedArea(ring)) === Math.sign(signedArea(reference)) ? ring : [...ring].reverse();
  let best = 0;
  let bestCost = Infinity;
  for (let shift = 0; shift < oriented.length; shift++) {
    let cost = 0;
    for (let i = 0; i < oriented.length && cost < bestCost; i++) cost += distance2(oriented[(i + shift) % oriented.length], reference[i]);
    if (cost < bestCost) { bestCost = cost; best = shift; }
  }
  return oriented.map((_, i) => oriented[(i + best) % oriented.length]);
}

export const lerp = (/** @type {Point} */ a, /** @type {Point} */ b, /** @type {number} */ t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const mix = (/** @type {Point[]} */ from, /** @type {Point[]} */ to, /** @type {number} */ t) => from.map((point, i) => lerp(point, to[i], t));

/** Polygon rings with shared point counts and alignment, keyed by keyframe year. @param {[number, Point[]][]} keyframes @returns {Frame[]} */
export function ringFrames(keyframes) {
  /** @type {Frame[]} */
  const rings = keyframes.map(([at, anchors]) => [at, resample(smooth(anchors, true), RING_POINTS, true)]);
  for (let i = 1; i < rings.length; i++) rings[i][1] = align(rings[i][1], rings[i - 1][1]);
  return rings;
}

/**
 * Prepared shapes of a lesson: polygon frames, with each split child starting
 * as its parent's ring and morphing into its own over SPLIT_YEARS.
 * @param {Record<string, any>} entities
 */
export function prepare(entities) {
  /** @type {Map<string, { frames?: Frame[], visible: [number, number] }>} */
  const prepared = new Map();
  /** @type {Map<string, string[]>} */
  const children = new Map();
  for (const [id, entity] of Object.entries(entities)) {
    if (entity.splitFrom) children.set(entity.splitFrom, [...(children.get(entity.splitFrom) ?? []), id]);
  }
  for (const [id, entity] of Object.entries(entities)) {
    prepared.set(id, { visible: [entity.span[0], entity.span[1]], frames: entity.shape === 'polygon' ? ringFrames(entity.keyframes) : undefined });
  }
  for (const [parentId, childIds] of children) {
    const parent = /** @type {{ frames: Frame[], visible: [number, number] }} */ (prepared.get(parentId));
    for (const childId of childIds) {
      const child = /** @type {{ frames: Frame[], visible: [number, number] }} */ (prepared.get(childId));
      const start = entities[childId].span[0];
      const from = ringAt(parent.frames, start);
      /** @type {Frame[]} */
      const own = child.frames.map(([at, ring]) => [at === start ? start + SPLIT_YEARS : at, ring]);
      own.sort((a, b) => a[0] - b[0]);
      child.frames = [[start, align(from, own[0][1])], ...own];
      parent.visible[1] = Math.min(parent.visible[1], start - 1e-6);
    }
  }
  return prepared;
}

/** @param {Frame[]} frames @param {number} time @returns {Point[]} */
export function ringAt(frames, time) {
  if (time <= frames[0][0]) return frames[0][1];
  for (let i = 1; i < frames.length; i++) {
    const [t1, ring1] = frames[i];
    if (time <= t1) {
      const [t0, ring0] = frames[i - 1];
      return mix(ring0, ring1, (time - t0) / (t1 - t0));
    }
  }
  return frames[frames.length - 1][1];
}

export const visibleAt = (/** @type {{ visible: [number, number] }} */ shape, /** @type {number} */ time) => time >= shape.visible[0] && time <= shape.visible[1];

/** Line anchors with point references resolved. @param {(string | Point)[]} path @param {Record<string, any>} entities @returns {Point[]} */
export const resolvePath = (path, entities) => path.map(anchor => typeof anchor === 'string' ? entities[anchor].at : anchor);

/** Great-circle distance in km. @param {Point} a @param {Point} b */
export function distanceKm([lon1, lat1], [lon2, lat2]) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** @param {Point} point @param {Point[]} ring */
export function pointInRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const distanceToSegment = (/** @type {Point} */ [x, y], /** @type {Point} */ [x0, y0], /** @type {Point} */ [x1, y1]) => {
  const dx = x1 - x0, dy = y1 - y0;
  const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - x0 - t * dx, y - y0 - t * dy);
};

/** The interior point farthest from the edge, found on a refining grid. Good enough for label placement. @param {Point[]} ring @returns {Point} */
export function labelPoint(ring) {
  const xs = ring.map(p => p[0]);
  const ys = ring.map(p => p[1]);
  let [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const edge = (/** @type {Point} */ point) => pointInRing(point, ring)
    ? Math.min(...ring.map((p, i) => distanceToSegment(point, p, ring[(i + 1) % ring.length]))) : -1;
  let best = [(x0 + x1) / 2, (y0 + y1) / 2];
  let bestScore = edge(best);
  for (let round = 0; round < 4; round++) {
    const steps = 12;
    for (let i = 0; i <= steps; i++) {
      for (let j = 0; j <= steps; j++) {
        const point = [x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * j / steps];
        const score = edge(point);
        if (score > bestScore) { bestScore = score; best = point; }
      }
    }
    const [w, h] = [(x1 - x0) / 4, (y1 - y0) / 4];
    [x0, x1, y0, y1] = [best[0] - w, best[0] + w, best[1] - h, best[1] + h];
  }
  return best;
}

/** Dash and gap lengths so a closed path of this screen length holds a whole number of dashes. @param {number} length */
export function closedDashes(length, period = 16, minimum = 4) {
  const count = Math.max(minimum, Math.round(length / period));
  const each = length / count;
  return [each * 0.62, each * 0.38];
}

/** Grid cells inside a, b, both and either, rasterised over both rings. @param {Point[]} a @param {Point[]} b */
export function ringOverlap(a, b, grid = 64) {
  const all = [...a, ...b];
  const xs = all.map(p => p[0]);
  const ys = all.map(p => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const cells = { a: 0, b: 0, both: 0, either: 0 };
  for (let i = 0; i < grid; i++) {
    for (let j = 0; j < grid; j++) {
      const point = [x0 + (x1 - x0) * (i + 0.5) / grid, y0 + (y1 - y0) * (j + 0.5) / grid];
      const inA = pointInRing(point, a);
      const inB = pointInRing(point, b);
      if (inA) cells.a++;
      if (inB) cells.b++;
      if (inA && inB) cells.both++;
      if (inA || inB) cells.either++;
    }
  }
  return cells;
}

/** Intersection over union of two rings, rasterised onto a grid over both. @param {Point[]} a @param {Point[]} b */
export function ringIoU(a, b, grid = 64) {
  const { both, either } = ringOverlap(a, b, grid);
  return either ? both / either : 0;
}

/** Score in [0, 1], reaching 0.5 exactly at the tolerance. */
export const toleranceScore = (/** @type {number} */ error, /** @type {number} */ tolerance) => Math.max(0, Math.min(1, 1 - error / (2 * tolerance)));

// --- Sketch exercises ---------------------------------------------------------
// Learners sketch a region or a route; these scores are first guesses, kept in
// one place so they can be tuned after user tests. Regions compare by overlap
// (IoU). Routes compare by the discrete Fréchet distance, which respects the
// order of points along both lines, unlike an overlap or Hausdorff measure.

export const SKETCH = {
  /** IoU that earns half credit; twice this earns full credit. */
  regionHalfIoU: 0.3,
  /** Route offset that earns half credit: this share of the route's length… */
  routeHalfShare: 0.15,
  /** …but never less than this many km, so short routes stay fair. */
  routeHalfKm: 120,
  /** Points both lines are resampled to before comparing. */
  routePoints: 48,
  /** Douglas–Peucker tolerance for drawn strokes, in degrees. */
  simplifyDegrees: 0.05,
};

const distanceToLine = (/** @type {Point} */ p, /** @type {Point} */ a, /** @type {Point} */ b) => distanceToSegment(p, a, b);

/** Douglas–Peucker simplification (planar, in degrees). @param {Point[]} points @param {number} tolerance @returns {Point[]} */
export function simplify(points, tolerance = SKETCH.simplifyDegrees) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = /** @type {number[]} */ (stack.pop());
    let index = -1;
    let farthest = tolerance;
    for (let i = first + 1; i < last; i++) {
      const d = distanceToLine(points[i], points[first], points[last]);
      if (d > farthest) { farthest = d; index = i; }
    }
    if (index >= 0) { keep[index] = 1; stack.push([first, index], [index, last]); }
  }
  return points.filter((_, i) => keep[i]);
}

/** Length of a polyline in km. @param {Point[]} points */
export const lengthKm = (points) => points.reduce((sum, point, i) => i ? sum + distanceKm(points[i - 1], point) : 0, 0);

/** Discrete Fréchet distance between two polylines, in km. @param {Point[]} a @param {Point[]} b */
export function frechetKm(a, b) {
  if (!a.length || !b.length) return Infinity;
  let row = new Float64Array(b.length);
  for (let i = 0; i < a.length; i++) {
    const next = new Float64Array(b.length);
    for (let j = 0; j < b.length; j++) {
      const d = distanceKm(a[i], b[j]);
      const before = i === 0 && j === 0 ? 0 : Math.min(i ? row[j] : Infinity, j ? next[j - 1] : Infinity, i && j ? row[j - 1] : Infinity);
      next[j] = Math.max(d, before);
    }
    row = next;
  }
  return row[b.length - 1];
}

/**
 * Scores a drawn route against the target line. Undirected routes may be drawn
 * either way. `offsetKm` is the Fréchet distance; `coverage` compares lengths.
 * @param {Point[]} drawn @param {Point[]} target @param {boolean} [directed]
 * @returns {{ score: number, offsetKm: number, coverage: number }}
 */
export function routeScore(drawn, target, directed = false) {
  if (drawn.length < 2) return { score: 0, offsetKm: Infinity, coverage: 0 };
  const n = SKETCH.routePoints;
  const a = resample(drawn, n, false);
  const b = resample(target, n, false);
  const offsetKm = Math.min(frechetKm(a, b), directed ? Infinity : frechetKm([...a].reverse(), b));
  const total = lengthKm(target);
  const half = Math.max(SKETCH.routeHalfKm, total * SKETCH.routeHalfShare);
  return { score: toleranceScore(offsetKm, half), offsetKm, coverage: total ? Math.min(1, lengthKm(drawn) / total) : 0 };
}

/**
 * Scores a drawn region against the target ring. `coverage` is the share of the
 * target the drawing covers, `iou` the overlap of both.
 * @param {Point[]} drawn @param {Point[]} target
 * @returns {{ score: number, iou: number, coverage: number }}
 */
export function regionScore(drawn, target) {
  if (drawn.length < 3) return { score: 0, iou: 0, coverage: 0 };
  const cells = ringOverlap(drawn, target);
  const iou = cells.either ? cells.both / cells.either : 0;
  return { score: Math.min(1, iou / (2 * SKETCH.regionHalfIoU)), iou, coverage: cells.b ? cells.both / cells.b : 0 };
}
