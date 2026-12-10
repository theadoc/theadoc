import { geoAzimuthalEqualArea, geoCentroid } from 'd3';

/** @typedef {number[]} Point */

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

/** Even-odd containment over all rings of a shape. @param {Point} point @param {Point[][]} rings */
export const pointInRings = (point, rings) => rings.reduce((inside, ring) => pointInRing(point, ring) !== inside, false);

/** @param {Point[][]} rings */
function bounds(rings) {
  let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity;
  for (const ring of rings) {
    for (const [x, y] of ring) {
      left = Math.min(left, x); right = Math.max(right, x);
      bottom = Math.min(bottom, y); top = Math.max(top, y);
    }
  }
  return { left, bottom, width: right - left, height: top - bottom };
}

/** @param {ReturnType<typeof bounds>} box @param {number} grid @param {(point: Point) => void} visit */
function sample({ left, bottom, width, height }, grid, visit) {
  if (!(width > 0 && height > 0) || !Number.isFinite(width * height)) return;
  for (let row = 0; row < grid; row++) {
    for (let col = 0; col < grid; col++) {
      visit([left + (col + 0.5) * width / grid, bottom + (row + 0.5) * height / grid]);
    }
  }
}

/** Counts cells inside a, b, both and either with even-odd fill. @param {Point[][]} a @param {Point[][]} b */
export function ringsOverlap(a, b, grid = 64) {
  const cells = { a: 0, b: 0, both: 0, either: 0 };
  sample(bounds([...a, ...b]), grid, point => {
    const inA = pointInRings(point, a);
    const inB = pointInRings(point, b);
    if (inA) cells.a++;
    if (inB) cells.b++;
    if (inA && inB) cells.both++;
    if (inA || inB) cells.either++;
  });
  return cells;
}

const GRID = 96;
const LOCATION_GATE = 0.30;
const WEIGHTS = { overlap: 0.70, size: 0.15, shape: 0.15 };

/** Measures filled area and centroid on the shape's own grid. @param {Point[][]} rings */
function measure(rings) {
  const box = bounds(rings);
  let count = 0, x = 0, y = 0;
  sample(box, GRID, point => {
    if (!pointInRings(point, rings)) return;
    count++;
    x += point[0];
    y += point[1];
  });
  return { area: count ? count * box.width * box.height / GRID ** 2 : 0, x: x / count, y: y / count };
}

/** @param {Point[][]} rings @param {ReturnType<typeof measure>} measure */
function normalize(rings, { area, x, y }) {
  const scale = Math.sqrt(area);
  return rings.map(ring => ring.map(point => [(point[0] - x) / scale, (point[1] - y) / scale]));
}

/**
 * Scores a geographic sketch against even-odd target rings. The area and
 * shape comparisons use separately sampled bounds so a misplaced sketch
 * still gets useful feedback. Shape is compared at equal area and centroid.
 * @param {Point[]} drawn @param {Point[][]} target
 */
export function regionScore(drawn, target) {
  const empty = { score: 0, iou: 0, coverage: 0, size: 0, shape: 0 };
  if (drawn.length < 3 || !target[0]?.length) return empty;
  const [lon, lat] = geoCentroid({
    type: 'MultiPoint', coordinates: target[0],
  });
  const projection = geoAzimuthalEqualArea().rotate([-lon, -lat]).scale(1).translate([0, 0]);
  /** @param {Point[][]} rings */
  const project = rings => rings.map(ring => ring.map(point =>
    /** @type {[number, number]} */ (projection(/** @type {[number, number]} */ (point)))));
  const a = project([drawn]);
  const b = project(target);
  const aMeasure = measure(a);
  const bMeasure = measure(b);
  if (!aMeasure.area || !bMeasure.area) return empty;

  const cells = ringsOverlap(a, b, GRID);
  const iou = cells.either ? cells.both / cells.either : 0;
  const coverage = cells.b ? cells.both / cells.b : 0;
  const size = Math.min(aMeasure.area, bMeasure.area) / Math.max(aMeasure.area, bMeasure.area);
  const aligned = ringsOverlap(normalize(a, aMeasure), normalize(b, bMeasure), GRID);
  const shape = aligned.either ? aligned.both / aligned.either : 0;
  const score = (WEIGHTS.overlap * iou + WEIGHTS.size * size + WEIGHTS.shape * shape) * Math.min(1, iou / LOCATION_GATE);
  return { score: Math.min(1, score), iou, coverage, size, shape };
}

/** @param {ReturnType<typeof regionScore>} result */
export function regionScoreText({ iou, size, shape }) {
  const percent = (/** @type {number} */ value) => Math.round(value * 100) + '%';
  return `Overlap ${percent(iou)} · Size ${percent(size)} · Shape ${percent(shape)}`;
}
