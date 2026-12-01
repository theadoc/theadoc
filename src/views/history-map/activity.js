import { activityPanel } from 'vizint';
import { datasetSetup } from 'vizint';
import {
  easeCubicInOut, geoArea, geoCircle, geoDistance, geoGraticule10, geoInterpolate, geoOrthographic, geoPath,
  pointers, select, timer, zoom, zoomIdentity,
} from 'd3';
import { progress as store, datasetPicker, datasetSession, loadProblem, recentTags, slot, state } from 'vizint';
import {
  closedDashes, distanceKm, EARTH_KM, labelPoint, prepare, resolvePath, ringAt, smooth, SPLIT_YEARS,
  toleranceScore, visibleAt,
} from './geometry.mjs';
import { placeCallout, towards } from './callout.mjs';
import { PASS } from 'vizint/srs';
import { lessonItems, nextItem, replay, SESSION_LENGTH } from './scheduler.mjs';

/**
 * @typedef {import('./scheduler.mjs').Item} Item
 * @typedef {{ shape: 'point' | 'line' | 'polygon', label: string, color: string, layer: string, span: [number, number],
 *   tier: string, sources: string[], labelAnchor?: [number, number], keyframes?: [number, number[][]][],
 *   splitFrom?: string, at?: [number, number], radius?: number, path?: (string | [number, number])[], directed?: boolean,
 *   practice?: { identify?: { distractors: string[] }, locate?: {}, place?: {}, when?: { years: number[], tolerance: number } } }} Entity
 * @typedef {{ time: number, title: string, core: string, text: string, more?: string, focus: string[], sources: string[],
 *   camera: { fit?: string[], center?: [number, number], zoom?: number } }} Stop
 * @typedef {{ name: string, primaryUrl: string, urls?: Record<string, string> }} Source
 * @typedef {{ title: string, topic: string, domain: [number, number], reviewed: boolean, layers: Record<string, string>,
 *   sources: Record<string, Source>, entities: Record<string, Entity>, stops: Stop[] }} Lesson
 * @typedef {{ land: number[][][][], lakes: number[][][][], rivers: number[][][] }} BaseLayer
 * @typedef {{ land: import('geojson').MultiPolygon, lakes: import('geojson').MultiPolygon, rivers: import('geojson').MultiLineString }} BaseShapes
 * @typedef {{ lon: number, lat: number, k: number }} Camera
 * @typedef {{ item: Item, time: number, visible: Set<string>, labels: boolean, options?: string[],
 *   answered?: { correct: boolean, score: number, guess?: [number, number] | number, chosen?: string } }} Question
 */

/** @template {HTMLElement} T @param {string} id @returns {T} */
const node = id => /** @type {T} */ (document.getElementById(id));
const mapElement = node('map');
const canvas = /** @type {HTMLCanvasElement} */ (node('base'));
const overlay = select(/** @type {SVGSVGElement} */ (/** @type {unknown} */ (node('overlay'))));
const shapesLayer = overlay.append('g');
const arrowsLayer = overlay.append('g');
const referenceLayer = overlay.append('g');
const labelsLayer = overlay.append('g');
const guessLayer = overlay.append('g');
const leaderLayer = overlay.append('g');
const ui = {
  explore: node('explore'), practice: node('practice'), modeExplore: node('mode-explore'), modePractice: node('mode-practice'),
  layerList: node('layer-list'), stopYear: node('stop-year'), stopCount: node('stop-count'), stopCore: node('stop-core'),
  stopText: node('stop-text'), stopMore: node('stop-more'), deeper: /** @type {HTMLDetailsElement} */ (node('stop-deeper')),
  sourceList: node('source-list'), callout: node('callout'), calloutYear: node('callout-year'), calloutText: node('callout-text'),
  draftNote: node('draft-note'), panel: node('panel'), prev: /** @type {HTMLButtonElement} */ (node('prev')), next: /** @type {HTMLButtonElement} */ (node('next')),
  back: /** @type {HTMLButtonElement} */ (node('back-to-stop')), year: node('year'), ticks: node('ticks'),
  time: /** @type {HTMLInputElement} */ (node('time')), prompt: node('prompt'), answers: node('answers'), session: node('session'),
  check: /** @type {HTMLButtonElement} */ (node('check')), skip: /** @type {HTMLButtonElement} */ (node('skip')),
  continue: /** @type {HTMLButtonElement} */ (node('continue')), exploredOnly: /** @type {HTMLInputElement} */ (node('explored-only')),
};

const lessons = slot('lesson');
node('picker').append(datasetPicker(lessons, { selectable: false }));

const MAX_ZOOM = 40;
const MIN_DOT_PX = 5;
const LINE_DASH = '10 6';

/** @type {Lesson | undefined} */
let lesson;
let lessonId = '';
/** @type {ReturnType<typeof prepare>} */
let prepared = new Map();
/** @type {import('vizint').Pack | undefined} */
let basePack;
/** @type {Map<string, BaseShapes>} */
const baseLayers = new Map();
/** @type {Set<string>} */
const loadingLayers = new Set();
/** @type {{ name: string, lon: number, lat: number }[]} */
/** @type {{name: string, country: string, lon: number, lat: number}[]} */
let capitals = [];
/** @type {string[]} */
let recentCountries = [];
const countryKey = (/** @type {string} */ name) => name.normalize('NFC').toLowerCase().trim().replace(/\s+/gu, ' ');
/** @type {Camera} */
let camera = { lon: 60, lat: 35, k: 1 };
let time = 1200;
/** @type {'explore' | 'practice'} */
let mode = 'explore';
let stopIndex = 0;
let free = false;
let moving = false;
/** @type {Set<string>} */
// Modern reference places are opt-in, so the history reads first.
let hiddenLayers = new Set(/** @type {string[]} */ (state.get('hidden-layers') ?? ['reference']));
/** @type {Item[]} */
let items = [];
/** @type {import('vizint').ScopedState | undefined} */
let lessonState;
/** @type {Question | undefined} */
let question;
let sessionCount = 0;
let sessionCorrect = 0;
/** @type {Item | undefined} */
let lastItem;
const projection = geoOrthographic().clipAngle(90).precision(0.4);
const context2d = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
let width = 0;
let height = 0;
const baseScale = () => Math.min(width, height) / 2 * 0.92;
const scale = () => baseScale() * camera.k;

// --- Camera -----------------------------------------------------------------

const mapSelection = select(mapElement);
let previous = zoomIdentity;
let programmatic = false;
/** @type {ReturnType<typeof timer> | undefined} */
let flight;
const zoomBehavior = zoom()
  .scaleExtent([1, MAX_ZOOM])
  .filter(event => !event.button && !(question && question.item.type === 'place' && !question.answered && event.type === 'dblclick'))
  .on('start', event => { if (event.sourceEvent) { flight?.stop(); flight = undefined; moving = true; } })
  .on('zoom', event => {
    const next = event.transform;
    if (event.sourceEvent && !programmatic) {
      if (next.k !== previous.k) {
        // Zoom about the pointer (or pinch centre): move the centre towards the
        // place under it by the share of the view that the zoom removes.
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

/** Flies the camera, and optionally time, to a target. @param {Camera} to @param {number} [toTime] */
function flyTo(to, toTime = time, duration = 1100) {
  flight?.stop();
  const from = { ...camera };
  const fromTime = time;
  const path = geoInterpolate([from.lon, from.lat], [to.lon, to.lat]);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  moving = true;
  flight = timer(elapsed => {
    const t = reduce ? 1 : easeCubicInOut(Math.min(1, elapsed / duration));
    const [lon, lat] = path(t);
    camera = { lon, lat, k: Math.exp(Math.log(from.k) + (Math.log(to.k) - Math.log(from.k)) * t) };
    time = fromTime + (toTime - fromTime) * t;
    setZoom(camera.k);
    if (t >= 1) {
      flight?.stop();
      flight = undefined;
      moving = false;
      time = toTime;
    }
    syncTimeline();
    draw();
  });
}

/** Lon/lat points that outline the given entities at a time. @param {string[]} ids @param {number} at */
function outline(ids, at) {
  if (!lesson) return [];
  const entities = lesson.entities;
  return ids.flatMap(id => {
    const entity = entities[id];
    if (entity.shape === 'polygon') return ringAt(/** @type {any} */ (prepared.get(id)?.frames), Math.max(at, entity.span[0]));
    if (entity.shape === 'line') return resolvePath(/** @type {any[]} */ (entity.path), entities);
    const [lon, lat] = /** @type {[number, number]} */ (entity.at);
    const degrees = Math.max(/** @type {number} */ (entity.radius), 150) / 111.2;
    return [[lon - degrees, lat], [lon + degrees, lat], [lon, lat - degrees], [lon, lat + degrees]];
  });
}

/** A camera that shows all points, with room to spare. @param {number[][]} points @param {number} [margin] */
function cameraFor(points, margin = 1.25) {
  if (!points.length) return camera;
  const lons = points.map(p => p[0]);
  const lats = points.map(p => p[1]);
  const center = /** @type {[number, number]} */ ([(Math.min(...lons) + Math.max(...lons)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2]);
  const radius = Math.max(...points.map(p => geoDistance(center, /** @type {[number, number]} */ (p)))) * margin;
  const half = Math.min(width, height) / 2 * 0.9;
  const wanted = half / Math.sin(Math.min(radius, 1.45));
  return { lon: center[0], lat: center[1], k: Math.max(1, Math.min(MAX_ZOOM, wanted / baseScale())) };
}

// --- Base map ---------------------------------------------------------------

/** @param {BaseLayer} data @returns {BaseShapes} */
const toShapes = data => ({
  land: { type: 'MultiPolygon', coordinates: data.land },
  lakes: { type: 'MultiPolygon', coordinates: data.lakes },
  rivers: { type: 'MultiLineString', coordinates: data.rivers },
});

/** @param {string} path */
function loadLayer(path) {
  if (!basePack || baseLayers.has(path) || loadingLayers.has(path) || !basePack.has(path)) return;
  const pack = basePack;
  loadingLayers.add(path);
  pack.json(path).then(data => {
    if (pack !== basePack) return;
    baseLayers.set(path, toShapes(data));
    loadingLayers.delete(path);
    draw();
  }, () => loadingLayers.delete(path));
}

/** Natural Earth 1:10m cells under the visible part of the globe. */
function visibleCells() {
  const cell = 30;
  const keys = new Set();
  for (let i = 0; i <= 8; i++) {
    for (let j = 0; j <= 6; j++) {
      const lonLat = projection.invert?.([width * i / 8, height * j / 6]);
      if (!lonLat || !Number.isFinite(lonLat[0]) || geoDistance(lonLat, [camera.lon, camera.lat]) > Math.PI / 2) continue;
      const x = Math.floor((lonLat[0] + 180) / cell) * cell - 180;
      const y = Math.min(60, Math.floor((lonLat[1] + 90) / cell) * cell - 90);
      keys.add(`10m/c${x}_${y}.json`);
    }
  }
  return [...keys];
}

/** The layers to draw now: detail follows the zoom, and stays coarser while moving. */
function baseDetail() {
  const kmPerPx = EARTH_KM / scale();
  const level = kmPerPx > 9 ? '110m' : kmPerPx > 2.6 || moving ? (moving && kmPerPx > 5 ? '110m' : '50m') : '10m';
  loadLayer('50m.json');
  if (level === '10m') {
    const cells = visibleCells().filter(path => basePack?.has(path));
    cells.forEach(loadLayer);
    const ready = cells.filter(path => baseLayers.has(path));
    if (cells.length && ready.length === cells.length) return { layers: ready.map(path => /** @type {BaseShapes} */ (baseLayers.get(path))), rivers: true };
  }
  const coarse = level !== '110m' && baseLayers.get('50m.json');
  if (coarse) return { layers: [coarse], rivers: true };
  const fallback = baseLayers.get('110m.json');
  return { layers: fallback ? [fallback] : [], rivers: false };
}

function drawBase() {
  const ratio = Math.min(2, devicePixelRatio || 1);
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const ctx = context2d;
  const styles = getComputedStyle(document.documentElement);
  const color = (/** @type {string} */ name) => styles.getPropertyValue(name).trim();
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const path = geoPath(projection, ctx);
  ctx.beginPath(); path({ type: 'Sphere' }); ctx.fillStyle = color('--ocean'); ctx.fill();
  ctx.beginPath(); path(geoGraticule10()); ctx.strokeStyle = '#ffffff55'; ctx.lineWidth = 0.6; ctx.stroke();
  const { layers, rivers } = baseDetail();
  ctx.fillStyle = color('--land');
  ctx.strokeStyle = color('--coast');
  ctx.lineWidth = 0.5;
  for (const layer of layers) { ctx.beginPath(); path(layer.land); ctx.fill(); ctx.stroke(); }
  ctx.fillStyle = color('--ocean');
  for (const layer of layers) { ctx.beginPath(); path(layer.lakes); ctx.fill(); }
  if (rivers) {
    ctx.strokeStyle = color('--river'); ctx.lineWidth = 0.8;
    for (const layer of layers) { ctx.beginPath(); path(layer.rivers); ctx.stroke(); }
  }
  ctx.beginPath(); path({ type: 'Sphere' }); ctx.strokeStyle = '#d6e4ec'; ctx.lineWidth = 1.5; ctx.stroke();
}

// --- History overlay --------------------------------------------------------

/** @type {Map<string, [number, number]>} */
const labelCache = new Map();

/** Visible entity ids right now. */
function visibleEntities() {
  if (!lesson) return [];
  if (question) return [...question.visible];
  return Object.keys(lesson.entities).filter(id => {
    const shape = prepared.get(id);
    return shape && visibleAt(shape, time) && !hiddenLayers.has(/** @type {Lesson} */ (lesson).entities[id].layer);
  });
}

/** GeoJSON for an entity at the current time, oriented for d3's spherical rules. @param {string} id */
function geometryOf(id) {
  const entity = /** @type {Lesson} */ (lesson).entities[id];
  if (entity.shape === 'line') {
    return /** @type {import('geojson').LineString} */ ({ type: 'LineString', coordinates: smooth(resolvePath(/** @type {any[]} */ (entity.path), /** @type {Lesson} */ (lesson).entities), false) });
  }
  if (entity.shape === 'point') {
    return /** @type {import('geojson').Polygon} */ (geoCircle().center(/** @type {[number, number]} */ (entity.at)).radius(/** @type {number} */ (entity.radius) / 111.2).precision(4)());
  }
  const ring = ringAt(/** @type {any} */ (prepared.get(id)?.frames), time);
  /** @type {import('geojson').Polygon} */
  const polygon = { type: 'Polygon', coordinates: [[...ring, ring[0]]] };
  if (geoArea(polygon) > 2 * Math.PI) polygon.coordinates[0].reverse();
  return polygon;
}

const onFront = (/** @type {[number, number]} */ point) => geoDistance(point, [camera.lon, camera.lat]) < Math.PI / 2 - 0.01;

/** Where to put an entity's label, in screen coordinates, or null when it is out of sight. @param {string} id */
function labelPosition(id) {
  const entity = /** @type {Lesson} */ (lesson).entities[id];
  /** @type {[number, number]} */
  let anchor;
  if (entity.labelAnchor) anchor = entity.labelAnchor;
  else if (entity.shape === 'point') anchor = /** @type {[number, number]} */ (entity.at);
  else if (entity.shape === 'line') {
    const points = smooth(resolvePath(/** @type {any[]} */ (entity.path), /** @type {Lesson} */ (lesson).entities), false);
    anchor = /** @type {[number, number]} */ (points[Math.floor(points.length / 2)]);
  } else {
    const key = `${id}@${Math.round(time)}`;
    if (!labelCache.has(key)) {
      const ring = ringAt(/** @type {any} */ (prepared.get(id)?.frames), time);
      labelCache.set(key, /** @type {[number, number]} */ (labelPoint(ring.filter((_, i) => i % 4 === 0))));
    }
    anchor = /** @type {[number, number]} */ (labelCache.get(key));
  }
  return onFront(anchor) ? projection(anchor) : null;
}

/** Which entities are emphasized; the rest are muted. */
function emphasized() {
  if (question?.answered) return new Set([question.item.entity]);
  if (mode === 'explore' && !free && lesson) return new Set(lesson.stops[stopIndex]?.focus ?? []);
  return null;
}

function drawOverlay() {
  if (!lesson) return;
  const entities = lesson.entities;
  const path = geoPath(projection);
  const ids = visibleEntities();
  const focus = emphasized();
  const pickable = question && !question.answered && question.item.type === 'locate';
  const order = { polygon: 0, line: 1, point: 2 };
  ids.sort((a, b) => order[entities[a].shape] - order[entities[b].shape]);

  shapesLayer.selectAll('path').data(ids, /** @param {any} d */ d => d).join('path')
    .attr('class', id => [
      'shape', entities[id].shape === 'line' ? 'line' : '',
      entities[id].directed ? 'marching' : '', focus && !focus.has(id) ? 'muted' : '', pickable ? 'pick' : '',
      question?.answered && id === question.item.entity ? 'answer' : '',
    ].join(' '))
    .attr('stroke', id => entities[id].color)
    .attr('fill', id => entities[id].shape === 'line' ? 'none' : entities[id].color)
    .attr('data-id', id => id)
    .each(function (id) {
      const element = /** @type {SVGPathElement} */ (this);
      const entity = entities[id];
      let d = path(geometryOf(id)) ?? '';
      if (entity.shape === 'point' && onFront(/** @type {[number, number]} */ (entity.at))) {
        const [x, y] = /** @type {[number, number]} */ (projection(/** @type {[number, number]} */ (entity.at)));
        const radius = /** @type {number} */ (entity.radius) / EARTH_KM * scale();
        if (radius < MIN_DOT_PX) d = `M${x - MIN_DOT_PX},${y}a${MIN_DOT_PX},${MIN_DOT_PX} 0 1,0 ${2 * MIN_DOT_PX},0a${MIN_DOT_PX},${MIN_DOT_PX} 0 1,0 ${-2 * MIN_DOT_PX},0`;
      }
      element.setAttribute('d', d);
      if (entity.shape === 'line') element.setAttribute('stroke-dasharray', LINE_DASH);
      else if (d) element.setAttribute('stroke-dasharray', closedDashes(element.getTotalLength()).map(n => n.toFixed(2)).join(' '));
    })
    .on('click', (event, id) => {
      if (!question || question.answered || question.item.type !== 'locate') return;
      event.stopPropagation();
      answerChoice(/** @type {string} */ (id));
    });

  // Arrowheads at the visible end of directed lines.
  const arrows = ids.filter(id => entities[id].directed).flatMap(id => {
    const points = smooth(resolvePath(/** @type {any[]} */ (entities[id].path), entities), false);
    const end = /** @type {[number, number]} */ (points.at(-1));
    const before = /** @type {[number, number]} */ (points.at(-3));
    if (!onFront(end) || !onFront(before)) return [];
    const [x1, y1] = /** @type {[number, number]} */ (projection(end));
    const [x0, y0] = /** @type {[number, number]} */ (projection(before));
    const angle = Math.atan2(y1 - y0, x1 - x0);
    const tip = (/** @type {number} */ a, /** @type {number} */ r) => `${x1 + Math.cos(angle + a) * r},${y1 + Math.sin(angle + a) * r}`;
    return [{ id, d: `M${tip(0, 4)}L${tip(2.6, 10)}L${tip(-2.6, 10)}Z` }];
  });
  arrowsLayer.selectAll('path').data(arrows, /** @param {any} d */ d => d.id).join('path')
    .attr('d', d => d.d).attr('fill', d => entities[d.id].color)
    .attr('class', d => focus && !focus.has(d.id) ? 'muted' : '');

  // Modern capitals: a solid reference layer, distinct from the dashed history.
  const showCapitals = !hiddenLayers.has('reference') && camera.k >= 2.5;
  const dots = showCapitals ? capitals.filter(place => onFront([place.lon, place.lat])) : [];
  const visibleCountries = new Set(dots.map(place => countryKey(place.country)));
  const highlighted = new Set(recentCountries.filter(country => visibleCountries.has(country)).slice(0, 2));
  referenceLayer.selectAll('g').data(dots, /** @param {any} d */ d => d.name).join(enter => {
    const group = enter.append('g');
    group.append('circle').attr('r', 2.5).attr('fill', '#5d6670');
    group.append('text').attr('x', 5).attr('y', 4).attr('fill', '#5d6670').style('font-weight', '400').style('font-size', '11px');
    return group;
  }).attr('transform', d => `translate(${projection([d.lon, d.lat])})`).select('text')
    .style('font-weight', d => highlighted.has(countryKey(d.country)) ? '700' : '400')
    .text(d => d.name);

  const showLabels = !question || question.labels || question.answered;
  // With a focus, only focused entities are labelled, so the stop reads clearly.
  const labels = showLabels ? ids.filter(id => !focus || focus.has(id) || Boolean(question)).flatMap(id => {
    const position = labelPosition(id);
    return position ? [{ id, position }] : [];
  }) : [];
  labelsLayer.selectAll('text').data(labels, /** @param {any} d */ d => d.id).join('text')
    .attr('x', d => d.position[0] + (entities[d.id].shape === 'point' ? 8 : 0))
    .attr('y', d => d.position[1] + (entities[d.id].shape === 'point' ? 4 : 0))
    .attr('text-anchor', d => entities[d.id].shape === 'point' ? 'start' : 'middle')
    .attr('fill', d => entities[d.id].color)
    .attr('class', d => focus && !focus.has(d.id) ? 'muted' : '')
    .text(d => entities[d.id].label);

  const guess = question?.answered?.guess;
  const marks = Array.isArray(guess) && onFront(guess) ? [projection(guess)] : [];
  guessLayer.selectAll('circle').data(marks).join('circle').attr('class', 'guess').attr('r', 5)
    .attr('cx', d => /** @type {[number, number]} */ (d)[0]).attr('cy', d => /** @type {[number, number]} */ (d)[1]);
  drawCallout();
}

// --- Callout ----------------------------------------------------------------

/** The stop whose core line belongs to an entity at a time: one that focuses it, nearest in time. @param {string} id @param {number} at */
function stopFor(id, at) {
  const stops = /** @type {Lesson} */ (lesson).stops.filter(stop => stop.focus.includes(id));
  return stops.sort((a, b) => Math.abs(a.time - at) - Math.abs(b.time - at))[0];
}

/** What the map should pin right now: a year, a core line and the entity it belongs to. */
function calloutContent() {
  if (!lesson) return null;
  if (mode === 'explore') {
    const stop = lesson.stops[stopIndex];
    return !free && stop ? { year: stop.time, text: stop.core, entity: stop.focus[0] } : null;
  }
  if (!question?.answered) return null;
  const stop = stopFor(question.item.entity, question.item.year ?? question.time);
  return stop ? { year: stop.time, text: stop.core, entity: question.item.entity } : null;
}

/** Pins the core line next to its shape, clear of the toolbar, zoom buttons and panel, with a leader line. */
function drawCallout() {
  const content = calloutContent();
  const entity = content && /** @type {Lesson} */ (lesson).entities[content.entity];
  const anchor = content ? labelPosition(content.entity) : null;
  if (!content || !entity || !anchor || !anchor.every(Number.isFinite)) {
    ui.callout.hidden = true;
    leaderLayer.selectAll('*').remove();
    return;
  }
  ui.calloutYear.textContent = formatYear(content.year);
  ui.calloutText.textContent = content.text;
  ui.callout.hidden = false;
  ui.callout.classList.toggle('away', Boolean(flight));
  const map = mapElement.getBoundingClientRect();
  const local = (/** @type {DOMRect} */ r) => ({ left: r.left - map.left, top: r.top - map.top, right: r.right - map.left, bottom: r.bottom - map.top });
  const panel = local(ui.panel.getBoundingClientRect());
  // On wide screens the panel floats over the map; on narrow ones it sits below.
  const avoid = [local(node('toolbar').getBoundingClientRect()), ...(panel.top < height - 1 ? [panel] : [])];
  const point = /** @type {[number, number]} */ ([anchor[0], anchor[1]]);
  const labels = /** @type {SVGTextElement[]} */ (labelsLayer.selectAll('text').nodes()).map(text => local(text.getBoundingClientRect()));
  const { x, y, edge, length } = placeCallout({
    anchor: point, w: ui.callout.offsetWidth, h: ui.callout.offsetHeight,
    bounds: { left: 8, top: 8, right: width - 52, bottom: height - 8 }, avoid, prefer: labels,
  });
  ui.callout.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  const isPoint = entity.shape === 'point';
  // For labelled shapes the leader stops short of the label text.
  const end = isPoint ? point : towards(point, edge, 12);
  const hide = Boolean(flight) || length < 14;
  leaderLayer.selectAll('line').data(hide ? [] : [0]).join('line').attr('class', 'leader')
    .attr('x1', edge[0]).attr('y1', edge[1]).attr('x2', end[0]).attr('y2', end[1]);
  leaderLayer.selectAll('circle').data(hide || !isPoint ? [] : [0]).join('circle').attr('class', 'leader-dot').attr('r', 4)
    .attr('cx', point[0]).attr('cy', point[1]);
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
  draw();
}).observe(mapElement);

node('zoom-in').addEventListener('click', () => mapSelection.transition().duration(250).call(/** @type {any} */ (zoomBehavior).scaleBy, 1.6));
node('zoom-out').addEventListener('click', () => mapSelection.transition().duration(250).call(/** @type {any} */ (zoomBehavior).scaleBy, 1 / 1.6));

// --- Timeline ---------------------------------------------------------------

const formatYear = (/** @type {number} */ at) => at < 0 ? `${-Math.round(at)} BC` : `${Math.round(at)}`;

function syncTimeline() {
  ui.time.value = String(Math.round(question?.item.type === 'when' && !question.answered ? Number(ui.time.value) : time));
  ui.year.textContent = formatYear(question?.item.type === 'when' && !question.answered ? Number(ui.time.value) : time);
  ui.year.classList.toggle('hidden', Boolean(question?.item.type === 'when' && !question.answered && !whenMoved));
}

function buildTimeline() {
  if (!lesson) return;
  const [start, end] = lesson.domain;
  ui.time.min = String(start);
  ui.time.max = String(end);
  ui.ticks.replaceChildren(...lesson.stops.map((stop, index) => {
    const tick = document.createElement('span');
    tick.style.left = `${(stop.time - start) / (end - start) * 100}%`;
    tick.title = `${formatYear(stop.time)}: ${stop.title}`;
    tick.dataset.index = String(index);
    return tick;
  }));
  syncTimeline();
}

let whenMoved = false;
ui.time.addEventListener('input', () => {
  if (question) {
    if (question.item.type === 'when' && !question.answered) { whenMoved = true; syncTimeline(); }
    else ui.time.value = String(Math.round(time));
    return;
  }
  flight?.stop();
  flight = undefined;
  time = Number(ui.time.value);
  if (!free) {
    free = true;
    ui.back.hidden = false;
    ui.back.textContent = `Back to stop ${stopIndex + 1}`;
  }
  syncTimeline();
  draw();
});

// --- Explore ----------------------------------------------------------------

function renderLayers() {
  if (!lesson) return;
  const entries = [...Object.entries(lesson.layers), ['reference', 'Modern capitals']];
  ui.layerList.replaceChildren(...entries.map(([key, label]) => {
    const row = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = !hiddenLayers.has(key);
    box.addEventListener('change', () => {
      if (box.checked) hiddenLayers.delete(key); else hiddenLayers.add(key);
      state.set('hidden-layers', [...hiddenLayers]);
      draw();
    });
    row.append(box, ` ${label}`);
    return row;
  }));
}

/** Facts an entity's stop introduces. @param {string} id */
function factsOf(id) {
  return items.filter(item => item.entity === id).map(item => item.fact);
}

/** @param {number} index @param {boolean} [animate] */
function showStop(index, animate = true) {
  if (!lesson) return;
  const stop = lesson.stops[index];
  stopIndex = index;
  free = false;
  ui.back.hidden = true;
  lessonState?.set('stop', index);
  ui.stopYear.textContent = formatYear(stop.time);
  ui.stopCount.textContent = `${index + 1} / ${lesson.stops.length}`;
  ui.stopCore.textContent = stop.core;
  ui.stopText.textContent = stop.text;
  ui.stopMore.textContent = stop.more ?? '';
  ui.deeper.open = false;
  ui.sourceList.replaceChildren(...stop.sources.map(key => {
    const source = /** @type {Lesson} */ (lesson).sources[key];
    const item = document.createElement('li');
    const link = Object.assign(document.createElement('a'), { href: source.primaryUrl, textContent: source.name, target: '_blank', rel: 'noopener' });
    item.append(link);
    for (const [label, url] of Object.entries(source.urls ?? {})) {
      item.append(' · ', Object.assign(document.createElement('a'), { href: url, textContent: label, target: '_blank', rel: 'noopener' }));
    }
    return item;
  }));
  ui.prev.disabled = index === 0;
  ui.next.disabled = index === lesson.stops.length - 1;
  ui.prev.setAttribute('aria-label', index ? `Previous stop: ${lesson.stops[index - 1].title}` : 'Previous stop');
  ui.next.setAttribute('aria-label', index < lesson.stops.length - 1 ? `Next stop: ${lesson.stops[index + 1].title}` : 'Next stop');
  for (const tick of ui.ticks.children) tick.classList.toggle('current', /** @type {HTMLElement} */ (tick).dataset.index === String(index));
  const view = stop.camera.fit ? cameraFor(outline(stop.camera.fit, stop.time))
    : { lon: /** @type {[number, number]} */ (stop.camera.center)[0], lat: /** @type {[number, number]} */ (stop.camera.center)[1], k: /** @type {number} */ (stop.camera.zoom) };
  if (animate) flyTo(view, stop.time);
  else { camera = view; time = stop.time; setZoom(camera.k); syncTimeline(); draw(); }
  store.append({ lesson: lessonId, keys: [...new Set(stop.focus.flatMap(factsOf))] });
}

ui.prev.addEventListener('click', () => showStop(Math.max(0, stopIndex - 1)));
ui.next.addEventListener('click', () => showStop(Math.min((lesson?.stops.length ?? 1) - 1, stopIndex + 1)));
ui.back.addEventListener('click', () => showStop(stopIndex));
addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]') || mode !== 'explore' || event.target instanceof HTMLInputElement) return;
  if (event.key === 'ArrowRight') ui.next.click();
  if (event.key === 'ArrowLeft') ui.prev.click();
});

// --- Practice ---------------------------------------------------------------

/** @param {'explore' | 'practice'} next */
function setMode(next) {
  mode = next;
  ui.modeExplore.setAttribute('aria-selected', String(next === 'explore'));
  ui.modePractice.setAttribute('aria-selected', String(next === 'practice'));
  ui.explore.hidden = next !== 'explore';
  ui.practice.hidden = next !== 'practice';
  ui.ticks.hidden = next !== 'explore';
  if (!lesson) return;
  if (next === 'explore') {
    question = undefined;
    showStop(stopIndex);
  } else {
    sessionCount = sessionCorrect = 0;
    ask();
  }
}
ui.modeExplore.addEventListener('click', () => setMode('explore'));
ui.modePractice.addEventListener('click', () => setMode('practice'));
ui.exploredOnly.checked = state.get('explored-only') !== false;
ui.exploredOnly.addEventListener('change', () => {
  state.set('explored-only', ui.exploredOnly.checked);
});

/** The moment an exercise shows an entity: its own shape once any split has settled. @param {string} id */
function practiceTime(id) {
  const entity = /** @type {Lesson} */ (lesson).entities[id];
  if (entity.shape === 'polygon') {
    const frames = /** @type {[number, number[][]][]} */ (prepared.get(id)?.frames);
    return Math.min(entity.span[1], Math.max(frames.at(-1)?.[0] ?? entity.span[0], entity.span[0] + SPLIT_YEARS));
  }
  return entity.span[0];
}

const shuffle = (/** @type {string[]} */ list) => list.map(value => [Math.random(), value]).sort((a, b) => Number(a[0]) - Number(b[0])).map(pair => /** @type {string} */ (pair[1]));
const progress = () => replay(store.read(), lessonId);

function ask() {
  if (!lesson) return;
  const entities = lesson.entities;
  whenMoved = false;
  ui.answers.replaceChildren();
  ui.check.hidden = true;
  ui.continue.hidden = true;
  ui.skip.hidden = false;
  ui.time.disabled = true;
  ui.session.textContent = `${sessionCount} of ${SESSION_LENGTH}`;
  if (sessionCount >= SESSION_LENGTH) {
    question = undefined;
    ui.prompt.textContent = `Session done: ${sessionCorrect} of ${SESSION_LENGTH} right.`;
    ui.skip.hidden = true;
    const again = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Another round' });
    again.addEventListener('click', () => { sessionCount = sessionCorrect = 0; ask(); });
    ui.answers.append(again);
    draw();
    return;
  }
  const item = nextItem(items, progress(), { exploredOnly: ui.exploredOnly.checked, last: lastItem });
  if (!item) {
    question = undefined;
    ui.prompt.textContent = 'Nothing to practise yet. Explore a few stops first, or untick “Only what I explored”.';
    ui.skip.hidden = true;
    draw();
    return;
  }
  lastItem = item;
  const entity = entities[item.entity];
  const at = item.type === 'when' ? /** @type {number} */ (item.year) : practiceTime(item.entity);
  question = { item, time: at, visible: new Set([item.entity]), labels: false };
  time = at;
  let view = cameraFor(outline([item.entity], at), 1.8);
  if (item.type === 'identify') {
    const options = shuffle([item.entity, ...shuffle(/** @type {string[]} */ (entity.practice?.identify?.distractors)).slice(0, 3)]);
    question.options = options;
    ui.prompt.textContent = entity.shape === 'line' ? 'Which route is this?' : entity.shape === 'point' ? 'Which place is this?' : 'Which of these is shown?';
    ui.answers.replaceChildren(...options.map(id => {
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: entities[id].label });
      button.dataset.id = id;
      button.addEventListener('click', () => answerChoice(id));
      return button;
    }));
  } else if (item.type === 'locate') {
    const candidates = Object.keys(entities).filter(id => entities[id].shape === entity.shape && entities[id].practice?.locate
      && visibleAt(/** @type {any} */ (prepared.get(id)), at));
    question.visible = new Set(candidates);
    view = cameraFor(outline(candidates, at), 1.15);
    ui.prompt.textContent = `Tap the ${entity.label} (${formatYear(at)}).`;
  } else if (item.type === 'place') {
    question.visible = new Set();
    const bearing = Math.random() * 2 * Math.PI;
    const offset = Math.random() * 12;
    const [lon, lat] = /** @type {[number, number]} */ (entity.at);
    view = { lon: lon + Math.cos(bearing) * offset, lat: lat + Math.sin(bearing) * offset * 0.6, k: Math.max(1, Math.min(MAX_ZOOM, Math.min(width, height) / 2 / Math.sin(0.42) / baseScale())) };
    ui.prompt.textContent = `Tap where this was: ${entity.label} (${formatYear(entity.span[0])}).`;
  } else {
    question.labels = true;
    ui.time.disabled = false;
    ui.time.value = String(Math.round((lesson.domain[0] + lesson.domain[1]) / 2));
    ui.check.hidden = false;
    ui.prompt.textContent = entity.shape === 'polygon' ? `When did the ${entity.label} look like this? Set the year on the timeline.`
      : `When did the ${entity.label} take place? Set the year on the timeline.`;
  }
  camera = view;
  setZoom(camera.k);
  syncTimeline();
  draw();
}

/** @param {boolean} correct @param {number} score @param {string} feedback @param {Partial<NonNullable<Question['answered']>>} [details] */
function finish(correct, score, feedback, details = {}) {
  if (!question || !lesson) return;
  const { item } = question;
  question.answered = { correct, score, ...details };
  store.append({ lesson: lessonId, score, keys: [item.fact], exercise: item.type });
  sessionCount++;
  if (correct) sessionCorrect++;
  ui.prompt.textContent = feedback;
  ui.check.hidden = true;
  ui.skip.hidden = true;
  ui.continue.hidden = false;
  ui.time.disabled = true;
  ui.session.textContent = `${sessionCount} of ${SESSION_LENGTH}`;
  for (const button of ui.answers.querySelectorAll('button')) {
    const element = /** @type {HTMLButtonElement} */ (button);
    element.disabled = true;
    if (element.dataset.id === item.entity) element.classList.add('correct');
    else if (element.dataset.id === details.chosen) element.classList.add('wrong');
  }
  if (item.type === 'when') { time = /** @type {number} */ (item.year); }
  question.visible.add(item.entity);
  syncTimeline();
  draw();
  ui.continue.focus();
}

/** @param {string} id */
function answerChoice(id) {
  if (!question || question.answered || !lesson) return;
  const label = lesson.entities[question.item.entity].label;
  const correct = id === question.item.entity;
  finish(correct, correct ? 1 : 0, correct ? `Yes, that is the ${label}.` : `That was the ${lesson.entities[id].label}. Highlighted: the ${label}.`, { chosen: id });
}

mapElement.addEventListener('click', event => {
  if (!question || question.answered || question.item.type !== 'place' || !lesson) return;
  const box = mapElement.getBoundingClientRect();
  const lonLat = projection.invert?.([event.clientX - box.left, event.clientY - box.top]);
  if (!lonLat || !Number.isFinite(lonLat[0]) || !onFront(lonLat)) return;
  const entity = lesson.entities[question.item.entity];
  const tolerance = Math.max(150, /** @type {number} */ (entity.radius) * 3);
  const km = distanceKm(lonLat, /** @type {[number, number]} */ (entity.at));
  const score = toleranceScore(km, tolerance);
  finish(score >= PASS, score, `${score >= PASS ? 'Close enough' : 'Not quite'}: ${Math.round(km)} km from ${entity.label}.`, { guess: lonLat });
});

ui.check.addEventListener('click', () => {
  if (!question || question.answered || question.item.type !== 'when' || !lesson) return;
  const entity = lesson.entities[question.item.entity];
  const guess = Number(ui.time.value);
  const actual = /** @type {number} */ (question.item.year);
  const tolerance = /** @type {number} */ (entity.practice?.when?.tolerance);
  const score = toleranceScore(Math.abs(guess - actual), tolerance);
  finish(score >= PASS, score, `${score >= PASS ? 'Yes' : 'Not quite'}: you said ${formatYear(guess)}, the map shows ${formatYear(actual)}.`, { guess });
});
ui.skip.addEventListener('click', () => ask());
ui.continue.addEventListener('click', () => ask());

// --- Loading ----------------------------------------------------------------

// The base map and reference layer are context: without them, a copied view
// still shows the lesson on a plain globe.
const begin = () => datasetSession({
  slots: { lesson: 'required', base: 'optional', reference: 'optional' },
  async load({ lesson: lessonPack, base, reference }) {
    const optional = (/** @type {Promise<any> | undefined} */ pending) => pending?.catch(error => { console.warn(error); return undefined; });
    const [data, coarse, points, practiced] = await Promise.all([/** @type {import('vizint').Pack} */ (lessonPack).json('lesson.json'),
      optional(base?.json('110m.json')), optional(reference?.json('points.json')), recentTags({ signal: 'practiced' })]);
    return { id: lessons.current, lesson: /** @type {Lesson} */ (data), base, coarse, points, practiced };
  },
  start(data, scoped) {
    lesson = data.lesson;
    lessonId = data.id;
    lessonState = scoped;
    prepared = prepare(lesson.entities);
    labelCache.clear();
    ui.draftNote.hidden = lesson.reviewed;
    if (data.base && data.coarse && basePack !== data.base) {
      basePack = data.base;
      baseLayers.clear();
      baseLayers.set('110m.json', toShapes(data.coarse));
    }
    capitals = data.points ?? [];
    recentCountries = data.practiced.map(({ tag }) => countryKey(tag));
    items = lessonItems(lessonId, lesson);
    renderLayers();
    buildTimeline();
    const saved = Number(scoped.get('stop'));
    stopIndex = Number.isInteger(saved) && saved >= 0 && saved < lesson.stops.length ? saved : 0;
    if (mode === 'explore') showStop(stopIndex, false);
    else ask();
  },
  onStatus(status) {
    if (status.state === 'loading') {
      ui.stopCore.textContent = '';
      ui.stopText.textContent = 'Loading…';
    } else if (status.state === 'error') {
      ui.stopText.replaceChildren(loadProblem(status, 'Could not load the lesson.'));
    }
  },
});

/** @type {ReturnType<typeof begin> | undefined} */
let session;
void datasetSetup('lesson', choice => {
  if (choice === 'practice' || choice === 'explore') setMode(choice);
  session ??= begin();
});

activityPanel(/** @type {HTMLDialogElement} */ (document.querySelector('[data-vizint-how-to]')), /** @type {HTMLElement} */ (document.querySelector('[data-vizint-open-how-to]')));
