import {
  easeCubicInOut, geoDistance, geoInterpolate, geoOrthographic, geoPath, pointers, select, timer, zoom, zoomIdentity,
} from 'd3';
import { datasetPicker, datasetSession, history, learn, loadProblem, slot, topics } from 'theadoc';
import { dailyRequested, playedDaily, seeded, shareButton, shareText, today } from 'theadoc/daily';
import { createBaseMap, distanceKm, EARTH_KM } from 'theadoc/globe';
import { layoutLabels } from './labels.mjs';
import { buildRound, replay } from './round.mjs';
import { band, formatKm, MAX_POINTS, points } from './scoring.mjs';

/**
 * @typedef {import('./round.mjs').City} City
 * @typedef {import('./geometry.mjs').LonLat} LonLat
 * @typedef {import('./labels.mjs').Placement} Placement
 * @typedef {{ lon: number, lat: number, k: number }} Camera
 * @typedef {{ ids: string[], center: LonLat, placed: Record<string, LonLat>, elapsed: number, done?: { seconds: number }, daily?: number }} Round
 * @typedef {{ id: string, pointerId: number, from: 'list' | 'map', start: [number, number], lift: number, moved: boolean,
 *   over?: LonLat }} Drag
 */

/** @template {HTMLElement} [T=HTMLElement] @param {string} id @returns {T} */
const node = id => /** @type {T} */ (document.getElementById(id));
const mapElement = node('map');
const canvas = /** @type {HTMLCanvasElement} */ (node('base'));
const overlayElement = /** @type {SVGSVGElement} */ (/** @type {unknown} */ (node('overlay')));
const overlay = select(overlayElement);
const layers = Object.fromEntries(['gaps', 'faint', 'leaders', 'labels', 'kms', 'marks']
  .map(name => [name, overlay.append('g').attr('class', `layer-${name}`)]));
const ui = {
  play: node('play'), result: node('result'), list: node('cities'), done: /** @type {HTMLButtonElement} */ (node('done')),
  seconds: node('seconds'), sweep: node('sweep'), hand: node('hand'), ticks: node('ticks'),
  took: node('took'), total: node('total'), show: node('show'), bars: node('bars'), again: node('again'),
  status: node('status'), ghost: node('ghost'), count: node('count'), daily: node('daily'),
  dailyLabel: node('daily-label'), resultLabel: node('result-label'), share: node('share'),
};
/** Cities in a daily: short, so it stays a quick game to compare with friends. */
const DAILY_SIZE = 5;
const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/** One cell per city for the shared result, by distance band. */
const CELLS = { 'spot on': '🟪', close: '🟩', roughly: '🟧', 'far off': '🟥' };
node('credits').append(datasetPicker('cities', { selectable: false }));

const MAX_ZOOM = 40;
/** Touch drags hold the crosshair this far above the finger, so it stays in sight. */
const TOUCH_LIFT = 44;
const DRAG_THRESHOLD = 4;
const REVEAL_MS = 750;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** @type {City[]} */
let cities = [];
/** @type {Map<string, City>} */
let byId = new Map();
/** @type {Round | undefined} */
let round;
/** @type {import('theadoc').ScopedState | undefined} */
let scoped;
/** performance.now() at which the clock would have read 0, once it runs. */
let startedAt = 0;
/** The clock waits for the first drag (or pick-up) of a round, also after a reload. */
let running = false;
/** @type {string | undefined} A city picked by tap or keyboard, placed by the next tap on the map. */
let armed;
/** @type {Drag | undefined} */
let drag;
/** Reveal position: 0 shows your guesses, 1 the real positions. */
let reveal = 1;
/** @type {ReturnType<typeof timer> | undefined} */
let revealTimer;
/** @type {string | undefined} The city the results list points at. */
let hot;

const cityAt = (/** @type {string} */ id) => {
  const city = /** @type {City} */ (byId.get(id));
  return /** @type {LonLat} */ ([city.lon, city.lat]);
};
const labelOf = (/** @type {string} */ id) => byId.get(id)?.label ?? id;

// --- Camera -----------------------------------------------------------------

let camera = /** @type {Camera} */ ({ lon: 10, lat: 30, k: 1 });
let moving = false;
const projection = geoOrthographic().clipAngle(90).precision(0.4);
const context2d = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
let width = 0;
let height = 0;
const baseScale = () => Math.min(width, height) / 2 * 0.92;
const scale = () => baseScale() * camera.k;
const onFront = (/** @type {LonLat} */ point) => geoDistance(point, [camera.lon, camera.lat]) < Math.PI / 2 - 0.01;

const mapSelection = select(mapElement);
let previous = zoomIdentity;
let programmatic = false;
/** @type {ReturnType<typeof timer> | undefined} */
let flight;
const zoomBehavior = zoom()
  .scaleExtent([1, MAX_ZOOM])
  // Crosshairs drag themselves; everything else turns and zooms the globe.
  .filter(event => !event.button && !drag && event.type !== 'dblclick'
    && !(event.target instanceof Element && event.target.closest('.crosshair')))
  .on('start', event => { if (event.sourceEvent) { flight?.stop(); flight = undefined; moving = true; } else if (!programmatic) moving = true; })
  .on('zoom', event => {
    const next = event.transform;
    if (event.sourceEvent && !programmatic) {
      if (next.k !== previous.k) {
        // Zoom about the pointer: move the centre towards the place under it.
        const points = pointers(event.sourceEvent, mapElement);
        const at = points.length ? [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length] : [width / 2, height / 2];
        const place = projection.invert?.(/** @type {[number, number]} */ (at));
        if (place && Number.isFinite(place[0]) && onFront(place)) {
          [camera.lon, camera.lat] = geoInterpolate([camera.lon, camera.lat], place)(1 - previous.k / next.k);
        }
      } else {
        const degrees = 180 / Math.PI / scale();
        camera.lon -= (next.x - previous.x) * degrees;
        camera.lat = Math.max(-85, Math.min(85, camera.lat + (next.y - previous.y) * degrees));
      }
    }
    camera.k = next.k;
    projection.scale(scale()).rotate([-camera.lon, -camera.lat]);
    previous = next;
    draw();
  })
  .on('end', () => { moving = Boolean(flight); draw(); });
mapSelection.call(/** @type {any} */ (zoomBehavior)).on('dblclick.zoom', null);

/** @param {number} k */
function setZoom(k) {
  programmatic = true;
  mapSelection.call(/** @type {any} */ (zoomBehavior).transform, zoomIdentity.translate(previous.x, previous.y).scale(k));
  programmatic = false;
}

/** @param {Camera} to */
function flyTo(to, duration = 1100) {
  flight?.stop();
  const from = { ...camera };
  const path = geoInterpolate([from.lon, from.lat], [to.lon, to.lat]);
  const instant = reducedMotion();
  moving = true;
  flight = timer(elapsed => {
    const t = instant ? 1 : easeCubicInOut(Math.min(1, elapsed / duration));
    const [lon, lat] = path(t);
    camera = { lon, lat, k: Math.exp(Math.log(from.k) + (Math.log(to.k) - Math.log(from.k)) * t) };
    setZoom(camera.k);
    if (t >= 1) {
      flight?.stop();
      flight = undefined;
      moving = false;
    }
    draw();
  });
}

node('zoom-in').addEventListener('click', () => mapSelection.transition().duration(250).call(/** @type {any} */ (zoomBehavior).scaleBy, 1.6));
node('zoom-out').addEventListener('click', () => mapSelection.transition().duration(250).call(/** @type {any} */ (zoomBehavior).scaleBy, 1 / 1.6));

// --- Base map ---------------------------------------------------------------

const baseMap = createBaseMap(() => draw());
/** Country borders, full and thinned for coarse views. @type {{ full: any, coarse: any } | undefined} */
let borders;

/**
 * Borders with every coordinate snapped to `step` degrees and repeats dropped,
 * for drawing a whole hemisphere quickly.
 * @param {any} geo @param {number} step
 */
function thinned(geo, step) {
  const snap = (/** @type {number[][]} */ ring) => ring.map(([x, y]) => [Math.round(x / step) * step, Math.round(y / step) * step])
    .filter((p, i, all) => i === 0 || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1]);
  const rings = (/** @type {any} */ geometry) => geometry.type === 'Polygon' ? geometry.coordinates
    : geometry.type === 'MultiPolygon' ? geometry.coordinates.flat() : [];
  return {
    type: 'MultiLineString',
    coordinates: geo.features.flatMap((/** @type {any} */ feature) => rings(feature.geometry)).map(snap).filter((/** @type {any[]} */ ring) => ring.length > 3),
  };
}

let palette = { ocean: '', land: '', coast: '', river: '', borders: '' };
function readPalette() {
  const styles = getComputedStyle(document.documentElement);
  const color = (/** @type {string} */ name) => styles.getPropertyValue(name).trim();
  palette = { ocean: color('--ocean'), land: color('--land'), coast: color('--coast'), river: color('--river'), borders: color('--borders') };
}

/** @param {import('d3').GeoPath<any, any>} path */
function drawBorders(path) {
  if (!borders) return;
  const coarse = moving || EARTH_KM / scale() > 4;
  context2d.beginPath();
  path(coarse ? borders.coarse : borders.full);
  context2d.strokeStyle = palette.borders;
  context2d.globalAlpha = 0.45;
  context2d.lineWidth = 0.6;
  context2d.stroke();
  context2d.globalAlpha = 1;
}

function drawBase() {
  baseMap.draw(context2d, projection, {
    width, height, moving, palette, river: { width: 0.6, alpha: 0.7 }, overLand: drawBorders,
  });
}

// --- Overlay ----------------------------------------------------------------

const measureContext = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
/** @type {Map<string, number>} */
const textWidths = new Map();
/** @param {string} text @param {string} font */
const textWidth = (text, font) => {
  const key = `${font}|${text}`;
  if (!textWidths.has(key)) { measureContext.font = font; textWidths.set(key, measureContext.measureText(text).width); }
  return /** @type {number} */ (textWidths.get(key));
};
const LABEL_FONT = '600 12px system-ui, sans-serif';
const KM_FONT = '700 11px system-ui, sans-serif';
const LABEL_H = 20;
/** Label positions from the last layout, and the offsets shown, which ease towards them. */
let layout = /** @type {Map<string, Placement>} */ (new Map());
/** @type {Map<string, [number, number]>} */
const shownOffsets = new Map();

/** Draws a crosshair into each entering group: a wide invisible hit area, a ring and four ticks. @param {any} group */
function crossInto(group) {
  group.append('circle').attr('class', 'hit').attr('r', 18);
  const cross = group.append('g').attr('class', 'cross');
  cross.append('circle').attr('r', 7);
  cross.append('path').attr('d', 'M-13 0h9M4 0h9M0-13v9M0 4v9');
  return group;
}

/**
 * @param {string} name @param {any[]} data @param {(enter: any) => any} build
 * @returns {any}
 */
const join = (name, data, build) => layers[name].selectAll(':scope > g, :scope > path, :scope > line')
  .data(data, (/** @type {any} */ d) => d.id).join(build);

function drawOverlay() {
  const finished = Boolean(round?.done);
  const screen = (/** @type {LonLat} */ point) => onFront(point) ? /** @type {[number, number]} */ (projection(point)) : undefined;
  /** @type {{ id: string, main: [number, number], faint?: [number, number], gap?: string, km?: { at: [number, number], text: string, color: string } }[]} */
  const items = [];
  /** @type {{ item: typeof items[number], km: number, along: (t: number) => number[] }[]} */
  const gaps = [];
  const gapPath = geoPath(projection);
  for (const id of round?.ids ?? []) {
    if (finished) {
      const guess = /** @type {LonLat} */ (round?.placed[id]);
      const real = cityAt(id);
      const along = geoInterpolate(guess, real);
      const main = screen(/** @type {LonLat} */ (along(reveal)));
      if (!main) continue;
      const item = {
        id, main, faint: screen(/** @type {LonLat} */ (along(1 - reveal))),
        gap: gapPath({ type: 'LineString', coordinates: [guess, real] }) ?? undefined,
      };
      items.push(item);
      gaps.push({ item, km: distanceKm(guess, real), along });
      continue;
    }
    const at = drag?.id === id ? drag.over : round?.placed[id];
    const main = at && screen(at);
    if (main) items.push({ id, main });
  }

  // Distance pills sit on their line, at the middle if that is clear of the
  // other pills and the crosshairs, else slid along it. Long lines go first.
  const marks = items.flatMap(({ main, faint }) => [main, ...(faint ? [faint] : [])])
    .map(([x, y]) => ({ left: x - 9, top: y - 9, right: x + 9, bottom: y + 9 }));
  /** @type {{ left: number, top: number, right: number, bottom: number }[]} */
  const kmBoxes = [];
  const clash = (/** @type {typeof marks[number]} */ a) => [...kmBoxes, ...marks]
    .some(b => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top);
  for (const { item, km, along } of gaps.sort((a, b) => b.km - a.km)) {
    if (km < 30) continue;
    const text = formatKm(km);
    const w = textWidth(text, KM_FONT) + 12;
    const boxAt = (/** @type {[number, number]} */ [x, y]) => ({ left: x - w / 2, top: y - 8, right: x + w / 2, bottom: y + 8 });
    const spots = [0.5, 0.4, 0.6, 0.3, 0.7, 0.22, 0.78].map(t => screen(/** @type {LonLat} */ (along(t)))).filter(spot => spot !== undefined);
    const at = spots.find(spot => !clash(boxAt(spot))) ?? spots[0];
    if (!at) continue;
    kmBoxes.push(boxAt(at));
    item.km = { at, text, color: band(km).color };
  }
  const zoomBox = { left: width - 52, top: 0, right: width, bottom: 100 };
  layout = layoutLabels(items.map(({ id, main }) => ({ id, x: main[0], y: main[1], w: textWidth(labelOf(id), LABEL_FONT) + 12, h: LABEL_H })), {
    bounds: { left: 0, top: 0, right: width, bottom: height }, previous: layout, avoid: [...kmBoxes, zoomBox],
  });
  // Labels glide to new spots instead of jumping.
  let easing = false;
  const offsets = new Map(items.map(({ id }) => {
    const { dx, dy } = /** @type {Placement} */ (layout.get(id));
    const shown = shownOffsets.get(id);
    if (!shown || reducedMotion()) return [id, /** @type {[number, number]} */ ([dx, dy])];
    const next = /** @type {[number, number]} */ ([shown[0] + (dx - shown[0]) * 0.3, shown[1] + (dy - shown[1]) * 0.3]);
    if (Math.abs(next[0] - dx) > 0.5 || Math.abs(next[1] - dy) > 0.5) easing = true;
    else return [id, /** @type {[number, number]} */ ([dx, dy])];
    return [id, next];
  }));
  shownOffsets.clear();
  for (const [id, offset] of offsets) shownOffsets.set(id, offset);

  overlay.classed('hovering', Boolean(hot && finished));
  const hotClass = (/** @type {any} */ selection) => selection.classed('pair', true).classed('hot', (/** @type {any} */ d) => d.id === hot);

  join('gaps', finished ? items.filter(item => item.gap) : [], enter => enter.append('path').attr('class', 'gap'))
    .call(hotClass).attr('d', (/** @type {any} */ d) => d.gap).attr('stroke', (/** @type {any} */ d) => band(distanceKm(/** @type {LonLat} */ (round?.placed[d.id]), cityAt(d.id))).color);
  join('faint', finished ? items.filter(item => item.faint) : [], enter => crossInto(enter.append('g').attr('class', 'faint')))
    .call(hotClass).attr('transform', (/** @type {any} */ d) => `translate(${d.faint[0]},${d.faint[1]})`);
  const labelBox = (/** @type {any} */ d) => {
    const [dx, dy] = /** @type {[number, number]} */ (offsets.get(d.id));
    const w = textWidth(labelOf(d.id), LABEL_FONT) + 12;
    return { x: d.main[0] + dx, y: d.main[1] + dy, w };
  };
  join('leaders', items, enter => enter.append('line').attr('class', 'leader')).call(hotClass).each(/** @this {any} */ function (/** @type {any} */ d) {
    const { x, y, w } = labelBox(d);
    const edge = [Math.max(x, Math.min(x + w, d.main[0])), Math.max(y, Math.min(y + LABEL_H, d.main[1]))];
    const length = Math.hypot(edge[0] - d.main[0], edge[1] - d.main[1]);
    const start = length > 9 ? [d.main[0] + (edge[0] - d.main[0]) * 9 / length, d.main[1] + (edge[1] - d.main[1]) * 9 / length] : edge;
    select(this).attr('x1', start[0]).attr('y1', start[1]).attr('x2', edge[0]).attr('y2', edge[1]).attr('visibility', length > 10 ? null : 'hidden');
  });
  join('labels', items, enter => {
    const g = enter.append('g').attr('class', 'label');
    g.append('rect').attr('height', LABEL_H);
    g.append('text').attr('x', 6).attr('y', LABEL_H / 2);
    return g;
  }).call(hotClass).each(/** @this {any} */ function (/** @type {any} */ d) {
    const { x, y, w } = labelBox(d);
    const g = select(this).attr('transform', `translate(${x},${y})`);
    g.select('rect').attr('width', w);
    g.select('text').text(labelOf(d.id));
  });
  join('kms', finished ? items.filter(item => item.km) : [], enter => {
    const g = enter.append('g').attr('class', 'km');
    g.append('rect').attr('height', 16).attr('y', -8);
    g.append('text');
    return g;
  }).call(hotClass).each(/** @this {any} */ function (/** @type {any} */ d) {
    const w = textWidth(d.km.text, KM_FONT) + 12;
    const g = select(this).attr('transform', `translate(${d.km.at[0]},${d.km.at[1]})`);
    g.select('rect').attr('x', -w / 2).attr('width', w).attr('fill', d.km.color);
    g.select('text').text(d.km.text);
  });
  join('marks', items, enter => crossInto(enter.append('g')))
    .call(hotClass)
    .attr('class', (/** @type {any} */ d) => `pair${d.id === hot ? ' hot' : ''}${finished ? '' : ' crosshair'}`)
    .attr('data-id', (/** @type {any} */ d) => d.id)
    .attr('transform', (/** @type {any} */ d) => `translate(${d.main[0]},${d.main[1]})`);
  if (easing) draw();
}

let frame = 0;
function draw() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    projection.scale(scale()).translate([width / 2, height / 2]).rotate([-camera.lon, -camera.lat]);
    drawBase();
    drawOverlay();
  });
}

new ResizeObserver(() => {
  const box = mapElement.getBoundingClientRect();
  width = box.width;
  height = box.height;
  overlay.attr('viewBox', `0 0 ${width} ${height}`);
  readPalette();
  draw();
}).observe(mapElement);

// --- Clock ------------------------------------------------------------------

for (let i = 0; i < 60; i += 5) {
  const a = i / 60 * 2 * Math.PI;
  const [inner, outer] = i % 15 === 0 ? [34, 42] : [37, 42];
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  line.setAttribute('x1', String(50 + inner * Math.sin(a)));
  line.setAttribute('y1', String(50 - inner * Math.cos(a)));
  line.setAttribute('x2', String(50 + outer * Math.sin(a)));
  line.setAttribute('y2', String(50 - outer * Math.cos(a)));
  if (i % 15 === 0) line.setAttribute('class', 'major');
  ui.ticks.append(line);
}

const elapsed = () => round?.done ? round.done.seconds * 1000 : running ? performance.now() - startedAt : round?.elapsed ?? 0;

function startClock() {
  if (running || !round || round.done) return;
  startedAt = performance.now() - round.elapsed;
  running = true;
}

/** Shows `ms` on the clock: the hand and sweep go round once a minute. @param {number} ms */
function showClock(ms) {
  const fraction = (ms / 60000) % 1;
  const a = fraction * 2 * Math.PI;
  const [x, y] = [50 + 44 * Math.sin(a), 50 - 44 * Math.cos(a)];
  ui.sweep.setAttribute('d', fraction > 0 ? `M50 50L50 6A44 44 0 ${fraction > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}Z` : '');
  ui.hand.setAttribute('transform', `rotate(${(fraction * 360).toFixed(2)} 50 50)`);
  ui.seconds.textContent = String(Math.floor(ms / 1000));
}

setInterval(() => { if (running && round && !round.done) showClock(elapsed()); }, 100);

function save() {
  if (!round || !scoped) return;
  if (!round.done) round.elapsed = elapsed();
  // A daily keeps its own slot, so the practice round waits for it.
  scoped.set(round.daily ? 'daily' : 'round', round);
}
addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

// --- Placing ----------------------------------------------------------------

const GRIP = '<svg class="grip" viewBox="0 0 10 16" aria-hidden="true"><g fill="currentColor"><circle cx="3" cy="3" r="1.4"/><circle cx="7" cy="3" r="1.4"/><circle cx="3" cy="8" r="1.4"/><circle cx="7" cy="8" r="1.4"/><circle cx="3" cy="13" r="1.4"/><circle cx="7" cy="13" r="1.4"/></g></svg>';
const TICK = '<svg class="tick" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function renderList() {
  ui.list.replaceChildren(...(round?.ids ?? []).map(id => {
    const item = document.createElement('li');
    item.dataset.id = id;
    item.tabIndex = 0;
    item.innerHTML = GRIP;
    item.append(Object.assign(document.createElement('span'), { textContent: labelOf(id) }));
    item.insertAdjacentHTML('beforeend', TICK);
    return item;
  }));
  ui.count.textContent = NUMBERS[round?.ids.length ?? 0] ?? String(round?.ids.length);
  syncList();
}

function syncList() {
  for (const item of /** @type {HTMLLIElement[]} */ ([...ui.list.children])) {
    const id = /** @type {string} */ (item.dataset.id);
    const placed = Boolean(round?.placed[id]);
    item.classList.toggle('placed', placed);
    item.classList.toggle('armed', armed === id);
    item.classList.toggle('dragging', Boolean(drag?.moved && drag.id === id));
    item.setAttribute('aria-label', `${labelOf(id)}${placed ? ', placed' : ''}. Drag onto the map, or press Enter and then tap the map.`);
  }
  ui.done.disabled = !round || round.ids.some(id => !round?.placed[id]);
  mapElement.classList.toggle('arming', Boolean(armed));
}

/** @param {string} id @param {LonLat} at */
function place(id, at) {
  if (!round || round.done) return;
  round.placed[id] = at;
  armed = undefined;
  save();
  syncList();
  draw();
}

/** @param {string | undefined} id */
function arm(id) {
  armed = id;
  if (id) startClock();
  syncList();
}

/** The globe point under a client position, or undefined off the globe. @param {number} x @param {number} y @returns {LonLat | undefined} */
function lonLatAtClient(x, y) {
  const box = mapElement.getBoundingClientRect();
  const [px, py] = [x - box.left, y - box.top];
  if (px < 0 || py < 0 || px > box.width || py > box.height) return undefined;
  const lonLat = projection.invert?.([px, py]);
  return lonLat && Number.isFinite(lonLat[0]) && onFront(lonLat) ? lonLat : undefined;
}

/** @param {PointerEvent} event @param {string} id @param {'list' | 'map'} from */
function beginDrag(event, id, from) {
  if (!round || round.done || drag || event.button) return;
  flight?.stop();
  flight = undefined;
  moving = false;
  draw();
  drag = {
    id, from, pointerId: event.pointerId, start: [event.clientX, event.clientY], moved: false,
    lift: event.pointerType === 'touch' ? TOUCH_LIFT : 0, over: round.placed[id],
  };
  addEventListener('pointermove', moveDrag);
  addEventListener('pointerup', endDrag);
  addEventListener('pointercancel', endDrag);
}

/** @param {PointerEvent} event */
function moveDrag(event) {
  if (!drag || event.pointerId !== drag.pointerId) return;
  if (!drag.moved && Math.hypot(event.clientX - drag.start[0], event.clientY - drag.start[1]) < DRAG_THRESHOLD) return;
  if (!drag.moved) { drag.moved = true; arm(undefined); startClock(); }
  event.preventDefault();
  const [x, y] = [event.clientX, event.clientY - drag.lift];
  drag.over = lonLatAtClient(x, y);
  ui.ghost.hidden = Boolean(drag.over);
  if (!drag.over) {
    ui.ghost.style.transform = `translate(${x}px, ${y}px)`;
    /** @type {HTMLElement} */ (ui.ghost.querySelector('span')).textContent = labelOf(drag.id);
  }
  draw();
}

/** @param {PointerEvent} event */
function endDrag(event) {
  if (!drag || event.pointerId !== drag.pointerId) return;
  const ended = drag;
  drag = undefined;
  removeEventListener('pointermove', moveDrag);
  removeEventListener('pointerup', endDrag);
  removeEventListener('pointercancel', endDrag);
  ui.ghost.hidden = true;
  if (!ended.moved) {
    // A tap on a row picks the city up for the next tap on the map.
    if (ended.from === 'list' && event.type === 'pointerup') arm(armed === ended.id ? undefined : ended.id);
  } else if (event.type === 'pointerup' && ended.over) {
    place(ended.id, ended.over);
    return;
  }
  // Dropped off the globe: a placed city keeps its spot, a new one stays in the list.
  syncList();
  draw();
}

ui.list.addEventListener('pointerdown', event => {
  const item = event.target instanceof Element && event.target.closest('li');
  if (item instanceof HTMLLIElement && item.dataset.id) beginDrag(event, item.dataset.id, 'list');
});
ui.list.addEventListener('keydown', event => {
  const item = event.target instanceof HTMLLIElement ? event.target : undefined;
  if (!item?.dataset.id || round?.done) return;
  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); arm(armed === item.dataset.id ? undefined : item.dataset.id); }
  if (event.key === 'Escape') arm(undefined);
});
overlayElement.addEventListener('pointerdown', event => {
  const mark = event.target instanceof Element && event.target.closest('.crosshair');
  const id = mark instanceof SVGElement ? mark.dataset.id : undefined;
  if (id) beginDrag(event, id, 'map');
});
mapElement.addEventListener('click', event => {
  if (!armed || !round || round.done) return;
  const at = lonLatAtClient(event.clientX, event.clientY);
  if (!at) return;
  const id = armed;
  place(id, at);
  // Keyboard users go on with the next city still to place.
  const next = round.ids.find(other => !round?.placed[other]);
  if (next && document.activeElement?.closest('#cities')) /** @type {HTMLElement | null} */ (ui.list.querySelector(`[data-id="${next}"]`))?.focus();
});
addEventListener('keydown', event => { if (event.key === 'Escape' && armed) arm(undefined); });

// --- Result -----------------------------------------------------------------

/** Moves the crosshairs between your guesses (0) and the real positions (1). @param {number} target */
function revealTo(target, delay = 0) {
  revealTimer?.stop();
  for (const button of /** @type {HTMLButtonElement[]} */ ([...ui.show.querySelectorAll('button')])) {
    button.setAttribute('aria-pressed', String((button.dataset.show === 'real') === (target === 1)));
  }
  const from = reveal;
  const duration = REVEAL_MS * Math.abs(target - from);
  if (reducedMotion() || !duration) { reveal = target; draw(); return; }
  revealTimer = timer(time => {
    const t = Math.max(0, Math.min(1, (time - delay) / duration));
    reveal = from + (target - from) * easeCubicInOut(t);
    draw();
    if (t >= 1) revealTimer?.stop();
  });
}

ui.show.addEventListener('click', event => {
  const button = event.target instanceof Element && event.target.closest('button');
  if (button instanceof HTMLButtonElement) revealTo(button.dataset.show === 'real' ? 1 : 0);
});

function finish() {
  if (!round || round.done || ui.done.disabled) return;
  const seconds = Math.round(elapsed() / 100) / 10;
  round.done = { seconds };
  running = false;
  arm(undefined);
  let total = 0;
  const daily = round.daily;
  for (const id of round.ids) {
    const km = distanceKm(round.placed[id], cityAt(id));
    total += points(km);
    const wikidata = byId.get(id)?.wikidata;
    learn({ about: wikidata ? [{ ref: `wikidata:${wikidata}`, label: labelOf(id) }] : topics,
      score: band(km).score, data: { city: id, km: Math.round(km * 10) / 10, ...(daily ? { daily } : {}) } });
  }
  // The round as a whole: its share of the maximum points, in quarters.
  const share = total / (MAX_POINTS * round.ids.length);
  learn({ about: topics, score: share >= 0.75 ? 2 : share >= 0.5 ? 1 : share >= 0.25 ? -1 : -2, data: {
    round: { seconds, points: total, cities: round.ids }, ...(daily ? { daily: dailyResult(round, total, seconds) } : {}),
  } });
  save();
  showResult();
  // Start from your guesses, then let the crosshairs travel to the truth.
  reveal = 0;
  revealTo(1, 400);
}
ui.done.addEventListener('click', finish);

function showResult() {
  if (!round?.done) return;
  const { placed, done } = round;
  ui.play.hidden = true;
  ui.result.hidden = false;
  showClock(done.seconds * 1000);
  ui.took.textContent = done.seconds.toFixed(1);
  const rows = round.ids.map(id => ({ id, km: distanceKm(placed[id], cityAt(id)) })).sort((a, b) => a.km - b.km);
  const total = rows.reduce((sum, row) => sum + points(row.km), 0);
  ui.total.textContent = `${total.toLocaleString('en')} of ${(MAX_POINTS * rows.length).toLocaleString('en')} points`;
  showDaily(round.daily ? dailyResult(round, total, done.seconds) : undefined);
  // Bars on a log scale from 10 km to 10,000 km.
  const share = (/** @type {number} */ km) => Math.max(0.03, Math.min(1, Math.log10(Math.max(km, 10) / 10) / 3));
  ui.bars.replaceChildren(...rows.map(({ id, km }) => {
    const item = document.createElement('li');
    item.dataset.id = id;
    item.tabIndex = 0;
    const { color } = band(km);
    const name = Object.assign(document.createElement('span'), { className: 'name', textContent: labelOf(id), title: labelOf(id) });
    const track = Object.assign(document.createElement('span'), { className: 'track' });
    const bar = Object.assign(document.createElement('span'), { className: 'bar' });
    bar.style.cssText = `display:block;width:${(share(km) * 100).toFixed(1)}%;background:${color}`;
    track.append(bar);
    const value = Object.assign(document.createElement('span'), { className: 'km', textContent: formatKm(km) });
    value.style.color = color;
    item.append(name, track, value);
    return item;
  }));
  ui.again.focus({ preventScroll: true });
}

/** @param {string | undefined} id */
function setHot(id) {
  hot = id;
  for (const item of /** @type {HTMLElement[]} */ ([...ui.bars.children])) item.classList.toggle('hot', item.dataset.id === id);
  draw();
}
for (const type of ['pointerover', 'focusin']) {
  ui.bars.addEventListener(type, event => {
    const item = event.target instanceof Element && event.target.closest('li');
    if (item instanceof HTMLElement) setHot(item.dataset.id);
  });
}
ui.bars.addEventListener('pointerleave', () => setHot(undefined));
ui.bars.addEventListener('focusout', () => setHot(undefined));

// --- Rounds -----------------------------------------------------------------

/** @param {Round} next @param {boolean} fly */
function startRound(next, fly) {
  round = next;
  hot = undefined;
  armed = undefined;
  layout = new Map();
  shownOffsets.clear();
  revealTimer?.stop();
  reveal = 1;
  running = false;
  renderList();
  ui.show.hidden = false;
  showDaily();
  if (next.done) showResult();
  else {
    ui.play.hidden = false;
    ui.result.hidden = true;
    showClock(elapsed());
  }
  const view = { lon: next.center[0], lat: next.center[1], k: 1 };
  if (fly) flyTo(view);
  else { camera = view; setZoom(1); draw(); }
  save();
}

function newRound(fly = true) {
  const { ids, center } = buildRound({ cities, cards: replay(history()) });
  startRound({ ids, center, placed: {}, elapsed: 0 }, fly);
}
ui.again.addEventListener('click', () => {
  if (round && !round.daily) { newRound(); return; }
  // Back from the daily to the practice round it interrupted.
  const saved = restore(scoped?.get('round'));
  if (saved && !saved.done) startRound(saved, true);
  else newRound();
});

// --- Daily ------------------------------------------------------------------

/** @param {Round} done @param {number} total @param {number} seconds @returns {import('theadoc/daily').DailyResult} */
const dailyResult = (done, total, seconds) => ({
  number: /** @type {number} */ (done.daily), score: total, max: MAX_POINTS * done.ids.length, seconds,
  cells: done.ids.map(id => CELLS[/** @type {keyof typeof CELLS} */ (band(distanceKm(done.placed[id], cityAt(id))).name)]).join(''),
});

/** Labels and the share button of a daily, or none for a practice round. @param {import('theadoc/daily').DailyResult} [result] */
function showDaily(result) {
  const label = round?.daily ? `Today's challenge #${round.daily}` : '';
  ui.dailyLabel.textContent = ui.resultLabel.textContent = label;
  ui.dailyLabel.hidden = ui.resultLabel.hidden = !label;
  ui.daily.hidden = Boolean(round?.daily);
  ui.again.textContent = round?.daily ? 'Back to practice' : 'Next round';
  ui.share.replaceChildren(...(result ? [shareButton(shareText({ title: 'City Map', ...result }))] : []));
}

/** Today's five cities, the same for everyone: seeded by the day, not by anyone's history. */
function startDaily(fly = true) {
  const { number, key } = today();
  const saved = restore(scoped?.get('daily'));
  if (saved && saved.daily === number) { startRound(saved, fly); return; }
  const played = playedDaily(history(), number);
  if (played) { showPlayed(played); return; }
  const random = seeded(`city-map/${slot('cities').current}/${key}`);
  const { ids, center } = buildRound({ cities, cards: new Map(), random, size: DAILY_SIZE });
  startRound({ ids, center, placed: {}, elapsed: 0, daily: number }, fly);
}
ui.daily.addEventListener('click', () => {
  if (round && !round.done && !round.daily) save();
  startDaily();
});

/** A daily finished on another device: only its summary is here. @param {import('theadoc/daily').DailyResult} result */
function showPlayed(result) {
  round = undefined;
  ui.play.hidden = true;
  ui.result.hidden = false;
  ui.show.hidden = true;
  ui.took.textContent = result.seconds.toFixed(1);
  ui.total.textContent = `${result.score.toLocaleString('en')} of ${result.max.toLocaleString('en')} points · ${result.cells}`;
  ui.bars.replaceChildren();
  ui.dailyLabel.textContent = ui.resultLabel.textContent = `Today's challenge #${result.number}`;
  ui.resultLabel.hidden = false;
  ui.again.textContent = 'Back to practice';
  ui.share.replaceChildren(shareButton(shareText({ title: 'City Map', ...result })));
  draw();
}

/** A saved round, if it still fits the cities. @param {any} saved @returns {Round | undefined} */
function restore(saved) {
  if (!saved || !Array.isArray(saved.ids) || !saved.ids.every((/** @type {string} */ id) => byId.has(id))) return undefined;
  if (!Array.isArray(saved.center) || typeof saved.placed !== 'object' || !saved.placed) return undefined;
  if (saved.done && saved.ids.some((/** @type {string} */ id) => !saved.placed[id])) return undefined;
  return saved;
}

// --- Loading ----------------------------------------------------------------

// The base map and borders are context: without them, the round still runs on a plain globe.
datasetSession({
  slots: { cities: 'required', base: 'optional', borders: 'optional' },
  async load({ cities: pack, base, borders: bordersPack }) {
    const optional = (/** @type {Promise<any> | undefined} */ pending) => pending?.catch(error => { console.warn(error); return undefined; });
    const [rows, coarse] = await Promise.all([/** @type {import('theadoc').Pack} */ (pack).json('cities.json'), optional(base?.json('110m.json'))]);
    return { rows: /** @type {City[]} */ (rows), base, coarse, bordersPack };
  },
  start(data, state, signal) {
    scoped = state;
    cities = data.rows;
    byId = new Map(cities.map(city => [city.id, city]));
    baseMap.use(data.base, data.coarse);
    borders = undefined;
    baseMap.invalidate();
    // Borders are large: load them after the round is up.
    data.bordersPack?.json('map.geo.json').then(geo => {
      if (signal.aborted) return;
      borders = { full: thinned(geo, 0.01), coarse: thinned(geo, 0.25) };
      baseMap.invalidate();
    }, error => console.warn(error));
    const saved = restore(state.get('round'));
    if (dailyRequested()) startDaily(false);
    else if (saved) startRound(saved, false);
    else newRound(false);
  },
  onStatus(status) {
    if (status.state === 'loading') ui.status.textContent = 'Loading…';
    else if (status.state === 'ready') ui.status.textContent = '';
    else ui.status.replaceChildren(loadProblem(status, 'Could not load the cities.'));
  },
});
