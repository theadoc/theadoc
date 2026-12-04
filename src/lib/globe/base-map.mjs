// The land, lakes and rivers of a `physical-map` dataset, drawn on an
// orthographic globe in a canvas. The dataset holds 110m.json and 50m.json
// whole, and the 1:10m scale in 30° cells (10m/c<lon>_<lat>.json, the top row
// starting at 60°N), as scripts/natural-earth-physical.mjs writes them.
// Detail follows the zoom and stays coarser while the globe moves.

import { geoArea, geoDistance, geoGraticule10, geoPath } from 'd3';
import { EARTH_KM } from './sphere.mjs';

/**
 * @typedef {{ land: import('geojson').MultiPolygon, lakes: import('geojson').MultiPolygon, rivers: import('geojson').MultiLineString }} BaseShapes
 * @typedef {{ ocean: string, land: string, coast: string, river: string }} BasePalette
 * @typedef {{
 *   width: number, height: number, moving: boolean, palette: BasePalette,
 *   river?: { width: number, alpha: number },
 *   overLand?: (path: import('d3').GeoPath<any, any>) => void,
 * }} DrawOptions
 */

const CELL = 30;
const graticule = geoGraticule10();

/**
 * d3 fills everything outside a ring wound the wrong way round, so one bad
 * lake would cover the globe. No real land or lake covers half the sphere.
 * @param {number[][][][]} polygons
 */
const sound = polygons => polygons.filter(coordinates => geoArea({ type: 'Polygon', coordinates: /** @type {any} */ (coordinates) }) < 2 * Math.PI);

/** @param {any} data @returns {BaseShapes} */
const toShapes = data => ({
  land: { type: 'MultiPolygon', coordinates: sound(data.land) },
  lakes: { type: 'MultiPolygon', coordinates: sound(data.lakes) },
  rivers: { type: 'MultiLineString', coordinates: data.rivers },
});

/**
 * A base map that loads its finer layers as the view needs them.
 * @param {() => void} redraw Called when a layer arrives.
 */
export function createBaseMap(redraw) {
  /** @type {import('theadoc').Pack | undefined} */
  let pack;
  /** @type {Map<string, BaseShapes>} */
  const layers = new Map();
  let loading = new Set();
  /** @type {WeakMap<CanvasRenderingContext2D, unknown[]>} */
  let painted = new WeakMap();

  function invalidate() {
    painted = new WeakMap();
    redraw();
  }

  /** @param {string} path */
  function load(path) {
    if (!pack || layers.has(path) || loading.has(path) || !pack.has(path)) return;
    const from = loading;
    from.add(path);
    pack.json(path).then(data => {
      if (from !== loading) return;
      layers.set(path, toShapes(data));
      loading.delete(path);
      invalidate();
    }, () => from.delete(path));
  }

  /** The 1:10m cells under the visible half of the globe. @param {import('d3').GeoProjection} projection @param {number} width @param {number} height */
  function visibleCells(projection, width, height) {
    const [lon, lat] = projection.rotate();
    const center = /** @type {[number, number]} */ ([-lon, -lat]);
    const keys = new Set();
    for (let i = 0; i <= 8; i++) {
      for (let j = 0; j <= 6; j++) {
        const lonLat = projection.invert?.([width * i / 8, height * j / 6]);
        if (!lonLat || !Number.isFinite(lonLat[0]) || geoDistance(lonLat, center) > Math.PI / 2) continue;
        const x = Math.floor((lonLat[0] + 180) / CELL) * CELL - 180;
        const y = Math.min(60, Math.floor((lonLat[1] + 90) / CELL) * CELL - 90);
        keys.add(`10m/c${x}_${y}.json`);
      }
    }
    return [...keys];
  }

  /** The layers to draw now. @param {import('d3').GeoProjection} projection @param {number} width @param {number} height @param {boolean} moving */
  function detail(projection, width, height, moving) {
    const kmPerPx = EARTH_KM / projection.scale();
    const level = kmPerPx > (moving ? 2.6 : 9) ? '110m' : moving || kmPerPx > 2.6 ? '50m' : '10m';
    load('50m.json');
    if (level === '10m') {
      const cells = visibleCells(projection, width, height).filter(path => pack?.has(path));
      cells.forEach(load);
      const ready = cells.filter(path => layers.has(path));
      if (cells.length && ready.length === cells.length) return { shapes: ready.map(path => /** @type {BaseShapes} */ (layers.get(path))), rivers: true };
    }
    const coarse = level !== '110m' && layers.get('50m.json');
    if (coarse) return { shapes: [coarse], rivers: !moving };
    const fallback = layers.get('110m.json');
    return { shapes: fallback ? [fallback] : [], rivers: false };
  }

  return {
    invalidate,
    /**
     * Switches to a dataset, given its already loaded 110m.json. Without
     * either, the globe stays plain ocean.
     * @param {import('theadoc').Pack | undefined} next @param {any} coarse
     */
    use(next, coarse) {
      const available = coarse ? next : undefined;
      if (available === pack) return;
      pack = available;
      layers.clear();
      loading = new Set();
      if (pack) layers.set('110m.json', toShapes(coarse));
      invalidate();
    },

    /**
     * Clears the canvas and draws ocean, graticule, land, lakes and rivers
     * through a projection already set for this frame.
     * @param {CanvasRenderingContext2D} ctx @param {import('d3').GeoProjection} projection @param {DrawOptions} options
     */
    draw(ctx, projection, { width, height, moving, palette, river = { width: 0.8, alpha: 1 }, overLand }) {
      const ratio = Math.min(2, devicePixelRatio || 1);
      const { canvas } = ctx;
      const key = [projection, ...projection.rotate(), ...projection.translate(), projection.scale(),
        width, height, ratio, moving, river.width, river.alpha, overLand, ...Object.values(palette)];
      const last = painted.get(ctx);
      const resized = canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio);
      if (!resized && last && last.length === key.length && key.every((value, index) => value === last[index])) return;
      if (resized) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const path = geoPath(projection, ctx);
      ctx.beginPath(); path({ type: 'Sphere' }); ctx.fillStyle = palette.ocean; ctx.fill();
      ctx.beginPath(); path(graticule); ctx.strokeStyle = '#ffffff55'; ctx.lineWidth = 0.6; ctx.stroke();
      const { shapes, rivers } = detail(projection, width, height, moving);
      ctx.fillStyle = palette.land;
      ctx.strokeStyle = palette.coast;
      ctx.lineWidth = 0.5;
      for (const layer of shapes) { ctx.beginPath(); path(layer.land); ctx.fill(); ctx.stroke(); }
      overLand?.(path);
      ctx.fillStyle = palette.ocean;
      for (const layer of shapes) { ctx.beginPath(); path(layer.lakes); ctx.fill(); }
      if (rivers) {
        ctx.strokeStyle = palette.river; ctx.lineWidth = river.width; ctx.globalAlpha = river.alpha;
        for (const layer of shapes) { ctx.beginPath(); path(layer.rivers); ctx.stroke(); }
        ctx.globalAlpha = 1;
      }
      ctx.beginPath(); path({ type: 'Sphere' }); ctx.strokeStyle = '#d6e4ec'; ctx.lineWidth = 1.5; ctx.stroke();
      painted.set(ctx, key);
    },
  };
}
