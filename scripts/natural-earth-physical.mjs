// Builds the stored files of the world-physical and world-capitals datasets
// from Natural Earth GeoJSON (public domain). Run once after downloading the
// layers listed below from https://github.com/nvkelso/natural-earth-vector:
//
//   node scripts/natural-earth-physical.mjs <folder with ne_*.geojson>
//
// Each scale becomes one compact layer file. The 10m scale is split into
// CELL-degree cells so a view zoomed in to a region reads only a few entries.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { geoArea } from 'd3';

const CELL = 30;
const DENSIFY = 1; // Degrees. Cell borders follow parallels, and d3 draws great circles.
const [source] = process.argv.slice(2);
if (!source) throw new Error('Usage: node scripts/natural-earth-physical.mjs <folder>');
const root = new URL('../src/datasets/', import.meta.url);

const read = async name => JSON.parse(await readFile(join(source, name), 'utf8'));
const round = value => Math.round(value * 1000) / 1000;
const quantize = points => points.map(([x, y]) => [round(x), round(y)])
  .filter((point, i, all) => i === 0 || point[0] !== all[i - 1][0] || point[1] !== all[i - 1][1]);

// d3 reads an outer ring clockwise and a hole counter-clockwise. A tiny ring
// that quantizing flattens can come out the other way round, and d3 then
// fills everything but it: a lake drawn over the whole globe. No real piece of
// land or lake covers half the sphere, so such a ring is dropped.
const covers = ring => geoArea({ type: 'Polygon', coordinates: [ring] });
const woundRight = (ring, hole) => hole ? covers(ring) > 2 * Math.PI : covers(ring) < 2 * Math.PI;
/** A polygon without flattened rings, or null when its outer ring goes. */
const sound = ([outer, ...holes]) => woundRight(outer, false) ? [outer, ...holes.filter(hole => woundRight(hole, true))] : null;

const polygons = geometry => geometry.type === 'Polygon' ? [geometry.coordinates]
  : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
const lines = geometry => geometry.type === 'LineString' ? [geometry.coordinates]
  : geometry.type === 'MultiLineString' ? geometry.coordinates : [];

/** Sutherland–Hodgman against one axis-aligned edge. */
function clipRing(ring, inside, cross) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const current = ring[i];
    const previous = ring[(i + ring.length - 1) % ring.length];
    if (inside(current)) {
      if (!inside(previous)) out.push(cross(previous, current));
      out.push(current);
    } else if (inside(previous)) {
      out.push(cross(previous, current));
    }
  }
  return out;
}

const atX = x => (a, b) => [x, a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])];
const atY = y => (a, b) => [a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]), y];

function clipPolygonRing(ring, [x0, y0, x1, y1]) {
  let points = ring.slice(0, -1);
  points = clipRing(points, p => p[0] >= x0, atX(x0));
  points = clipRing(points, p => p[0] <= x1, atX(x1));
  points = clipRing(points, p => p[1] >= y0, atY(y0));
  points = clipRing(points, p => p[1] <= y1, atY(y1));
  if (points.length < 3) return null;
  const dense = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    dense.push(a);
    const steps = Math.floor(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) / DENSIFY);
    for (let s = 1; s < steps; s++) dense.push([a[0] + (b[0] - a[0]) * s / steps, a[1] + (b[1] - a[1]) * s / steps]);
  }
  const closed = quantize([...dense, dense[0]]);
  return closed.length >= 4 ? closed : null;
}

/** Liang–Barsky per segment, joining consecutive inside pieces. */
function clipLine(line, [x0, y0, x1, y1]) {
  const pieces = [];
  let current = null;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1];
    const [bx, by] = line[i];
    const dx = bx - ax;
    const dy = by - ay;
    let t0 = 0;
    let t1 = 1;
    let visible = true;
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
      if (p === 0) { if (q < 0) visible = false; continue; }
      const r = q / p;
      if (p < 0) { if (r > t1) visible = false; else if (r > t0) t0 = r; }
      else if (r < t0) visible = false; else if (r < t1) t1 = r;
    }
    if (!visible) { current = null; continue; }
    const start = [ax + t0 * dx, ay + t0 * dy];
    const end = [ax + t1 * dx, ay + t1 * dy];
    if (!current || t0 > 0) { current = [start]; pieces.push(current); }
    current.push(end);
    if (t1 < 1) current = null;
  }
  return pieces.map(quantize).filter(piece => piece.length >= 2);
}

const bounds = points => points.reduce(([x0, y0, x1, y1], [x, y]) =>
  [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)], [Infinity, Infinity, -Infinity, -Infinity]);
const overlaps = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

function layer(land, lakes, rivers, box) {
  const clipPolygons = collection => collection.flatMap(feature => polygons(feature.geometry)).flatMap(polygon => {
    if (!box) return [polygon.map(quantize).filter(ring => ring.length >= 4)];
    if (!overlaps(bounds(polygon[0]), box)) return [];
    const [outer, ...holes] = polygon.map(ring => clipPolygonRing(ring, box));
    return outer ? [[outer, ...holes.filter(Boolean)]] : [];
  }).filter(polygon => polygon.length && polygon[0].length >= 4).map(sound).filter(Boolean);
  const clipLines = collection => collection.flatMap(feature => lines(feature.geometry))
    .flatMap(line => box ? clipLine(line, box) : [quantize(line)]).filter(line => line.length >= 2);
  return { land: clipPolygons(land), lakes: clipPolygons(lakes), rivers: clipLines(rivers) };
}

const output = new URL('world-physical/files/', root);
await rm(output, { recursive: true, force: true });
await mkdir(new URL('10m/', output), { recursive: true });
const sizes = [];
for (const scale of ['110m', '50m', '10m']) {
  const [land, lakes, rivers] = await Promise.all(['land', 'lakes', 'rivers_lake_centerlines']
    .map(name => read(`ne_${scale}_${name}.geojson`).then(collection => collection.features)));
  if (scale !== '10m') {
    const bytes = JSON.stringify(layer(land, lakes, rivers));
    await writeFile(new URL(`${scale}.json`, output), bytes);
    sizes.push([scale, bytes.length]);
    continue;
  }
  for (let x = -180; x < 180; x += CELL) {
    for (let y = -90; y < 90; y += CELL) {
      const cell = layer(land, lakes, rivers, [x, y, x + CELL, y + CELL]);
      if (!cell.land.length && !cell.lakes.length && !cell.rivers.length) continue;
      const bytes = JSON.stringify(cell);
      await writeFile(new URL(`10m/c${x}_${y}.json`, output), bytes);
      sizes.push([`10m/c${x}_${y}`, bytes.length]);
    }
  }
}

const places = (await read('ne_110m_populated_places.geojson')).features
  .filter(({ properties }) => properties.ADM0CAP === 1 || properties.adm0cap === 1)
  .map(({ properties, geometry }) => ({ name: properties.NAME ?? properties.name, country: properties.ADM0NAME ?? properties.adm0name, lon: round(geometry.coordinates[0]), lat: round(geometry.coordinates[1]) }))
  .sort((a, b) => a.name.localeCompare(b.name));
await mkdir(new URL('world-capitals/files/', root), { recursive: true });
await writeFile(new URL('world-capitals/files/points.json', root), JSON.stringify(places));

const total = sizes.reduce((sum, [, size]) => sum + size, 0);
const cells = sizes.filter(([name]) => name.startsWith('10m/'));
console.log(`Wrote ${sizes.length} files, ${(total / 1e6).toFixed(1)} MB; 10m cells max ${(Math.max(...cells.map(([, s]) => s)) / 1e6).toFixed(2)} MB; ${places.length} capitals.`);
for (const [name, size] of sizes.filter(([name]) => !name.startsWith('10m/'))) console.log(name, size);
