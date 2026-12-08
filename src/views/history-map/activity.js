import { datasetSetup } from 'theadoc';
import {
  easeCubicInOut, geoArea, geoCircle, geoDistance, geoInterpolate, geoOrthographic, geoPath,
  pointers, select, timer, zoom, zoomIdentity,
} from 'd3';
import { progress as store, datasetPicker, datasetSession, loadProblem, query, slot, state } from 'theadoc';
import {
  closedDashes, lerp, liveShape, prepare, regionScore, resolvePath, routeScore, shapeAt, shapeLabelPoint, simplify,
  smooth, toleranceScore, visibleAt,
} from './geometry.mjs';
import { placeCallout, towards } from './callout.mjs';
import { createBaseMap, distanceKm, EARTH_KM } from 'theadoc/globe';
import { PASS } from 'theadoc/srs';
import { dailyRequested, playedDaily, seeded, shareButton, shareText, today } from 'theadoc/daily';
import { buildRound, dailyRound, dailyStories, factOf, MIN_SEEN, replay, storyFact, whatOptions } from './practice.mjs';
import { correctBlock, stagedScore, stagesFor } from './staged-year.mjs';
import { layoutPins, nearestPin } from './pins.mjs';
import { createOrdering } from './sortable.mjs';

/**
 * @typedef {import('./practice.mjs').Exercise} Exercise
 * @typedef {import('./practice.mjs').Kind} Kind
 * @typedef {import('./practice.mjs').PlaceMode} PlaceMode
 * @typedef {{ shape: 'point' | 'line' | 'polygon', label: string, color: string, layer: string, span: [number, number],
 *   tier: string, sources: string[], labelAnchor?: [number, number], keyframes?: [number, Record<string, { outer: number[][], holes?: Record<string, number[][]> }>][],
 *   splitFrom?: string, at?: [number, number], radius?: number, path?: (string | [number, number])[], directed?: boolean }} Entity
 * @typedef {{ id: string, time: number, precision: 'year' | 'decade' | 'century', title: string, core: string, text: string,
 *   more?: string, icon?: string, focus: string[], sources: string[], camera: { fit?: string[], center?: [number, number], zoom?: number },
 *   ask: { what?: { distractors: string[] }, place?: { target: string } } }} Stop
 * @typedef {{ name: string, primaryUrl: string, urls?: Record<string, string> }} Source
 * @typedef {{ title: string, topic: string, domain: [number, number], reviewed: boolean, layers: Record<string, string>,
 *   sources: Record<string, Source>, icons: Record<string, { paths: string[] }>, entities: Record<string, Entity>, stops: Stop[] }} Lesson
 * @typedef {{ lon: number, lat: number, k: number }} Camera
 * @typedef {[number, number]} LonLat
 * @typedef {{ key: string, stop: Stop, entity: string }} CalloutContent
 * @typedef {{ mode: 'region' | 'route', points: LonLat[], closed: boolean }} Sketch
 * @typedef {{ visible: string[] | null, labelled: Set<string> | null, emphasis: Set<string> | null, callout: CalloutContent | null,
 *   sketch?: Sketch, guess?: LonLat }} Scene
 *   Everything the map shows besides the camera and time: `visible` null means
 *   whatever the time and layers show, `labelled` null labels all of them.
 */

/** @template {HTMLElement} T @param {string} id @returns {T} */
const node = id => /** @type {T} */ (document.getElementById(id));
const appElement = node('app');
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
  explore: node('explore'), practice: node('practice'), toggle: /** @type {HTMLButtonElement} */ (node('practice-toggle')),
  layerList: node('layer-list'), stopYear: node('stop-year'), stopCount: node('stop-count'), stopCore: node('stop-core'),
  stopText: node('stop-text'), stopMore: node('stop-more'), deeper: /** @type {HTMLDetailsElement} */ (node('stop-deeper')),
  sourceList: node('source-list'), callouts: node('callouts'), toolbar: node('toolbar'),
  draftNote: node('draft-note'), panel: node('panel'), prev: /** @type {HTMLButtonElement} */ (node('prev')), next: /** @type {HTMLButtonElement} */ (node('next')),
  back: /** @type {HTMLButtonElement} */ (node('back-to-stop')), year: node('year'), timeline: node('timeline'), pins: node('pins'), track: node('track'),
  stems: select(/** @type {SVGSVGElement} */ (/** @type {unknown} */ (node('stems')))),
  time: /** @type {HTMLInputElement} */ (node('time')), prompt: node('prompt'), exercise: node('exercise'),
  roundStep: node('round-step'), roundDots: node('round-dots'),
  confirm: /** @type {HTMLButtonElement} */ (node('confirm')), redraw: /** @type {HTMLButtonElement} */ (node('redraw')),
  continue: /** @type {HTMLButtonElement} */ (node('continue')),
  daily: /** @type {HTMLButtonElement} */ (node('daily')),
};

const lessons = slot('lesson');
node('picker').append(datasetPicker(lessons, { selectable: false }));

const MAX_ZOOM = 40;
const MIN_DOT_PX = 5;
const LINE_DASH = '10 6';
const PIN_SIZE = 26;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** @type {Lesson | undefined} */
let lesson;
let lessonId = '';
/** @type {ReturnType<typeof prepare>} */
let prepared = new Map();
/** @type {{name: string, country: string, lon: number, lat: number, wikidata?: string, countryWikidata?: string}[]} */
let capitals = [];
/** How much the learner recently practised each place elsewhere, by Wikidata ID. @type {Map<string, number>} */
let recentPlaces = new Map();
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
/** @type {import('theadoc').ScopedState | undefined} */
let lessonState;
/** @type {Scene} */
let scene = { visible: [], labelled: null, emphasis: null, callout: null };
const projection = geoOrthographic().clipAngle(90).precision(0.4);
const context2d = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
let width = 0;
let height = 0;
const baseScale = () => Math.min(width, height) / 2 * 0.92;
const scale = () => baseScale() * camera.k;

const formatYear = (/** @type {number} */ at) => at < 0 ? `${-Math.round(at)} BC` : `${Math.round(at)}`;
const stopById = (/** @type {string} */ id) => /** @type {Stop} */ (lesson?.stops.find(stop => stop.id === id));
const colorOf = (/** @type {Stop} */ stop) => lesson?.entities[stop.focus[0]]?.color ?? '#9a4a1f';
const progress = () => replay(store.read(), lessonId);

/** The stop's icon, stroked in its colour, or undefined. @param {Stop} stop @param {string} [className] */
function iconOf(stop, className = 'icon') {
  const icon = stop.icon ? lesson?.icons[stop.icon] : undefined;
  if (!icon) return undefined;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  svg.style.stroke = colorOf(stop);
  for (const d of icon.paths) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

/** Fades an element in. @param {Element} element @param {Keyframe[]} [from] */
function fadeIn(element, from = [{ opacity: 0 }, { opacity: 1 }], duration = 220) {
  if (!reducedMotion()) element.animate(from, { duration, easing: 'ease-out' });
}

/** Fades an element out where it is, then removes it. @param {Element} element @param {Keyframe[]} [to] */
function fadeOut(element, to = [{ opacity: 1 }, { opacity: 0 }], duration = 160) {
  if (reducedMotion()) { element.remove(); return; }
  element.animate(to, { duration, easing: 'ease-in', fill: 'forwards' }).onfinish = () => element.remove();
}

// --- Camera -----------------------------------------------------------------

const mapSelection = select(mapElement);
let previous = zoomIdentity;
let programmatic = false;
/** @type {ReturnType<typeof timer> | undefined} */
let flight;
const zoomBehavior = zoom()
  .scaleExtent([1, MAX_ZOOM])
  .filter(event => {
    if (event.button) return false;
    // While sketching, one finger or the mouse draws; wheel and pinch still zoom.
    if (sketching()) return event.type === 'wheel' || (event.touches?.length ?? 0) > 1;
    return !(placing() && event.type === 'dblclick');
  })
  .on('start', event => { if (event.sourceEvent) { flight?.stop(); flight = undefined; moving = true; } else if (!programmatic) moving = true; })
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
  const instant = reducedMotion();
  moving = true;
  flight = timer(elapsed => {
    const t = instant ? 1 : easeCubicInOut(Math.min(1, elapsed / duration));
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
    if (entity.shape === 'polygon') return liveShape(shapeAt(/** @type {any} */ (prepared.get(id)?.frames), Math.max(at, entity.span[0]))).flatMap(part => part[0]);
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

/** The camera a stop asks for. @param {Stop} stop @returns {Camera} */
function stopView(stop) {
  return stop.camera.fit ? cameraFor(outline(stop.camera.fit, stop.time))
    : { lon: /** @type {[number, number]} */ (stop.camera.center)[0], lat: /** @type {[number, number]} */ (stop.camera.center)[1], k: /** @type {number} */ (stop.camera.zoom) };
}

// --- Base map ---------------------------------------------------------------

const baseMap = createBaseMap(() => draw());

/** Map colours, read once per resize rather than every frame. */
let palette = { ocean: '', land: '', coast: '', river: '' };
function readPalette() {
  const styles = getComputedStyle(document.documentElement);
  const color = (/** @type {string} */ name) => styles.getPropertyValue(name).trim();
  palette = { ocean: color('--ocean'), land: color('--land'), coast: color('--coast'), river: color('--river') };
}

function drawBase() {
  baseMap.draw(context2d, projection, { width, height, moving, palette });
}

// --- History overlay --------------------------------------------------------

/** Label points of polygon keyframes, by entity and frame. @type {Map<string, [number, number]>} */
const labelCache = new Map();

/** Visible entity ids right now. */
function visibleEntities() {
  if (!lesson) return [];
  if (scene.visible) return [...scene.visible];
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
  // d3 fills to the right of a ring on the sphere: outer rings run clockwise,
  // holes the other way. A ring read as more than half the globe is reversed.
  const parts = liveShape(shapeAt(/** @type {any} */ (prepared.get(id)?.frames), time)).map(rings => rings.map((ring, i) => {
    const closed = [...ring, ring[0]];
    const large = geoArea({ type: 'Polygon', coordinates: [closed] }) > 2 * Math.PI;
    return (i === 0) === large ? closed.reverse() : closed;
  }));
  return /** @type {import('geojson').MultiPolygon} */ ({ type: 'MultiPolygon', coordinates: parts });
}

const onFront = (/** @type {[number, number]} */ point) => geoDistance(point, [camera.lon, camera.lat]) < Math.PI / 2 - 0.01;

/**
 * A polygon's label point now: computed once per keyframe and blended between
 * them, so a flight through time costs nothing per frame. @param {string} id
 */
function polygonLabel(id) {
  const frames = /** @type {[number, number[][][][]][]} */ (prepared.get(id)?.frames);
  const at = (/** @type {number} */ i) => {
    const key = `${id}#${i}`;
    const coarse = frames[i][1].map(part => part.map(ring => ring.filter((_, j) => j % 4 === 0)));
    if (!labelCache.has(key)) labelCache.set(key, /** @type {[number, number]} */ (shapeLabelPoint(coarse)));
    return /** @type {[number, number]} */ (labelCache.get(key));
  };
  if (time <= frames[0][0]) return at(0);
  for (let i = 1; i < frames.length; i++) {
    if (time <= frames[i][0]) return /** @type {[number, number]} */ (lerp(at(i - 1), at(i), (time - frames[i - 1][0]) / (frames[i][0] - frames[i - 1][0])));
  }
  return at(frames.length - 1);
}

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
  } else anchor = polygonLabel(id);
  return onFront(anchor) ? projection(anchor) : null;
}

// Label boxes come from measured text widths, so placing the callout reads no layout.
const measureContext = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
measureContext.font = '600 12px system-ui, sans-serif';
/** @type {Map<string, number>} */
const textWidths = new Map();
const textWidth = (/** @type {string} */ text) => {
  if (!textWidths.has(text)) textWidths.set(text, measureContext.measureText(text).width);
  return /** @type {number} */ (textWidths.get(text));
};

/** @type {{ x: number, y: number, id: string, start: boolean }[]} */
let labelBoxes = [];

function drawOverlay() {
  if (!lesson) return;
  const entities = lesson.entities;
  const path = geoPath(projection);
  const ids = visibleEntities();
  const focus = scene.emphasis;
  const order = { polygon: 0, line: 1, point: 2 };
  ids.sort((a, b) => order[entities[a].shape] - order[entities[b].shape]);

  shapesLayer.selectAll('path').data(ids, /** @param {any} d */ d => d).join('path')
    .attr('class', id => [
      'shape', entities[id].shape === 'line' ? 'line' : '',
      entities[id].directed ? 'marching' : '', focus ? (focus.has(id) ? 'emphasized' : 'muted') : '',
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
      // Fitting dashes to a closed outline measures the path, so only at rest.
      else if (!d) element.removeAttribute('stroke-dasharray');
      else if (!moving) element.setAttribute('stroke-dasharray', closedDashes(element.getTotalLength()).map(n => n.toFixed(2)).join(' '));
      else if (!element.hasAttribute('stroke-dasharray')) element.setAttribute('stroke-dasharray', LINE_DASH);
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
  const showCapitals = !hiddenLayers.has('reference') && camera.k >= 2.5 && mode === 'explore';
  const dots = showCapitals ? capitals.filter(place => onFront([place.lon, place.lat])) : [];
  // The two visible capitals whose city or country was practised most recently elsewhere stand out.
  const recency = (/** @type {typeof capitals[number]} */ place) => Math.max(
    recentPlaces.get(place.wikidata ?? '') ?? 0, recentPlaces.get(place.countryWikidata ?? '') ?? 0);
  const highlighted = new Set(dots.filter(place => recency(place) > 0)
    .sort((a, b) => recency(b) - recency(a)).slice(0, 2).map(place => place.name));
  referenceLayer.selectAll('g').data(dots, /** @param {any} d */ d => d.name).join(enter => {
    const group = enter.append('g');
    group.append('circle').attr('r', 2.5).attr('fill', '#5d6670');
    group.append('text').attr('x', 5).attr('y', 4).attr('fill', '#5d6670').style('font-weight', '400').style('font-size', '11px');
    return group;
  }).attr('transform', d => `translate(${projection([d.lon, d.lat])})`).select('text')
    .style('font-weight', d => highlighted.has(d.name) ? '700' : '400')
    .text(d => d.name);

  const labelled = scene.labelled;
  const labels = ids.filter(id => !labelled || labelled.has(id)).flatMap(id => {
    const position = labelPosition(id);
    return position ? [{ id, position }] : [];
  });
  labelBoxes = labels.map(({ id, position }) => {
    const start = entities[id].shape === 'point';
    return { id, start, x: position[0] + (start ? 8 : 0), y: position[1] + (start ? 4 : 0) };
  });
  // Labels fade in and out; a leaving label stays where it was while it fades.
  labelsLayer.selectAll('text:not(.leaving)').data(labelBoxes, /** @param {any} d */ d => d.id).join(
    enter => enter.append('text').each(function () { fadeIn(this); }),
    update => update,
    exit => exit.classed('leaving', true).each(function () { fadeOut(/** @type {Element} */ (this)); }),
  )
    .attr('x', d => d.x)
    .attr('y', d => d.y)
    .attr('text-anchor', d => d.start ? 'start' : 'middle')
    .attr('fill', d => entities[d.id].color)
    .attr('class', d => focus && !focus.has(d.id) ? 'muted' : '')
    .text(d => entities[d.id].label);

  drawSketch();
  drawCallout();
}

/** The learner's sketch or tap, in lon/lat so it stays put under zoom. */
function drawSketch() {
  const sketch = scene.sketch;
  const path = geoPath(projection);
  /** @type {{ d: string, region: boolean }[]} */
  const lines = sketch && sketch.points.length > 1 ? [{
    region: sketch.mode === 'region',
    d: path({ type: 'LineString', coordinates: sketch.closed ? [...sketch.points, sketch.points[0]] : sketch.points }) ?? '',
  }] : [];
  guessLayer.selectAll('path').data(lines).join('path').attr('class', d => `sketch${d.region ? ' region' : ''}`).attr('d', d => d.d);
  const guess = scene.guess;
  const marks = guess && onFront(guess) ? [/** @type {[number, number]} */ (projection(guess))] : [];
  guessLayer.selectAll('circle').data(marks).join('circle').attr('class', 'guess').attr('r', 5)
    .attr('cx', d => d[0]).attr('cy', d => d[1]);
}

// --- Callout ----------------------------------------------------------------
// One element per callout. A new one waits until the camera has arrived, is
// placed once and fades in; the old one is let go where it stands and fades
// out. Nothing that is leaving is ever repositioned.

/** @type {{ key: string, entity: string, element: HTMLElement, w: number, h: number, shown: boolean } | undefined} */
let callout;

function presentCallout() {
  const content = scene.callout;
  if (callout && callout.key === content?.key) return;
  if (callout) {
    const leaving = callout.element;
    if (callout.shown) fadeOut(leaving, [{ opacity: 1 }, { opacity: 0, transform: 'scale(.96)' }]);
    else leaving.remove();
    leaderLayer.selectAll('*').remove();
    callout = undefined;
  }
  if (!content) return;
  const element = document.createElement('div');
  element.className = 'callout';
  const icon = iconOf(content.stop);
  const year = document.createElement('b');
  year.textContent = formatYear(content.stop.time);
  const text = document.createElement('span');
  text.textContent = content.stop.core;
  element.append(...(icon ? [icon] : []), year, text);
  ui.callouts.append(element);
  callout = { key: content.key, entity: content.entity, element, w: element.offsetWidth, h: element.offsetHeight, shown: false };
}

/** Avoided areas (toolbar, floating panel, practice button) in map coordinates, refreshed when they resize. */
let avoid = /** @type {{ left: number, top: number, right: number, bottom: number }[]} */ ([]);
function refreshAvoid() {
  const map = mapElement.getBoundingClientRect();
  const local = (/** @type {DOMRect} */ r) => ({ left: r.left - map.left, top: r.top - map.top, right: r.right - map.left, bottom: r.bottom - map.top });
  const panel = local(ui.panel.getBoundingClientRect());
  // On wide screens the panel floats over the map; on narrow ones it sits below.
  avoid = [local(ui.toolbar.getBoundingClientRect()), ...(panel.top < map.height - 1 ? [panel] : [])];
  if (!ui.toggle.hidden) avoid.push(local(ui.toggle.getBoundingClientRect()));
}

/** Pins the core line next to its shape, clear of the toolbar, panel and labels, with a leader line. */
function drawCallout() {
  if (!callout || !lesson) { leaderLayer.selectAll('*').remove(); return; }
  const entity = lesson.entities[callout.entity];
  const anchor = labelPosition(callout.entity);
  // Wait for the camera to arrive before showing a new callout.
  if (!callout.shown && flight) return;
  const visible = Boolean(anchor && anchor.every(Number.isFinite));
  callout.element.style.visibility = visible ? '' : 'hidden';
  if (!anchor || !visible) { leaderLayer.selectAll('*').remove(); return; }
  const point = /** @type {[number, number]} */ ([anchor[0], anchor[1]]);
  const prefer = labelBoxes.map(box => {
    const w = textWidth(lesson?.entities[box.id].label ?? '');
    const left = box.start ? box.x : box.x - w / 2;
    return { left, right: left + w, top: box.y - 11, bottom: box.y + 4 };
  });
  const { x, y, edge, length } = placeCallout({
    anchor: point, w: callout.w, h: callout.h,
    bounds: { left: 8, top: 8, right: width - 52, bottom: height - 8 }, avoid, prefer,
  });
  callout.element.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
  if (!callout.shown) {
    callout.shown = true;
    callout.element.classList.add('shown');
    fadeIn(callout.element, [{ opacity: 0, transform: 'translateY(6px) scale(.97)' }, { opacity: 1, transform: 'none' }], 240);
  }
  const isPoint = entity.shape === 'point';
  // For labelled shapes the leader stops short of the label text.
  const end = isPoint ? point : towards(point, edge, 12);
  const hide = length < 14;
  leaderLayer.selectAll('line').data(hide ? [] : [0]).join(enter => enter.append('line').each(function () { fadeIn(this); }))
    .attr('class', 'leader').attr('x1', edge[0]).attr('y1', edge[1]).attr('x2', end[0]).attr('y2', end[1]);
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

/** Changes what the map shows. @param {Scene} next */
function setScene(next) {
  scene = next;
  presentCallout();
  draw();
}

new ResizeObserver(() => {
  const box = mapElement.getBoundingClientRect();
  width = box.width;
  height = box.height;
  overlay.attr('viewBox', `0 0 ${width} ${height}`);
  readPalette();
  refreshAvoid();
  draw();
}).observe(mapElement);
const avoidObserver = new ResizeObserver(() => { refreshAvoid(); draw(); });
for (const element of [ui.panel, ui.toolbar, ui.toggle]) avoidObserver.observe(element);

function zoomBy(/** @type {number} */ factor) {
  const target = reducedMotion() ? mapSelection : mapSelection.transition().duration(250);
  target.call(/** @type {any} */ (zoomBehavior).scaleBy, factor);
}

node('zoom-in').addEventListener('click', () => zoomBy(1.6));
node('zoom-out').addEventListener('click', () => zoomBy(1 / 1.6));

// --- Timeline ---------------------------------------------------------------

function syncTimeline() {
  ui.time.value = String(Math.round(time));
  const label = formatYear(time);
  ui.year.textContent = label;
  ui.time.setAttribute('aria-valuetext', label);
}

/** @type {import('./pins.mjs').Pin[]} */
let pinLayout = [];

/** Lays the event pins out along the track. */
function renderPins() {
  if (!lesson) return;
  const [start, end] = lesson.domain;
  const box = ui.pins.getBoundingClientRect();
  if (!box.width) return;
  const stops = lesson.stops;
  const focusedPin = ui.pins.contains(document.activeElement)
    ? /** @type {HTMLElement | null} */ (document.activeElement)?.closest('[data-stops]') : null;
  const focusedIndex = Number(/** @type {HTMLElement | null} */ (focusedPin)?.dataset.stops?.split(' ')[0]);
  closeCluster();
  pinLayout = layoutPins(stops.map(stop => (stop.time - start) / (end - start) * box.width), { width: box.width, size: PIN_SIZE }).sort((a, b) => a.stops[0] - b.stops[0]);
  const middle = box.height / 2;
  ui.pins.replaceChildren(...pinLayout.map(pin => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `pin ${pin.lane}`;
    button.style.left = `${pin.x}px`;
    button.dataset.stops = pin.stops.join(' ');
    if (pin.stops.length > 1) {
      button.classList.add('cluster');
      button.setAttribute('aria-expanded', 'false');
      button.textContent = String(pin.stops.length);
      const years = pin.stops.map(i => formatYear(stops[i].time));
      button.setAttribute('aria-label', `${pin.stops.length} events, ${years[0]} to ${years.at(-1)}`);
    } else {
      const stop = stops[pin.stops[0]];
      button.append(iconOf(stop) ?? Object.assign(document.createElement('span'), { className: 'dot' }));
      const dot = /** @type {HTMLElement | null} */ (button.querySelector('.dot'));
      if (dot) dot.style.background = colorOf(stop);
      button.setAttribute('aria-label', `${formatYear(stop.time)}: ${stop.title}`);
      button.title = `${formatYear(stop.time)}: ${stop.title}`;
    }
    return button;
  }));
  /** @type {{ x1: number, y1: number, x2: number, stops: number[] }[]} */
  const stems = pinLayout.flatMap(pin => pin.stops.map(i => ({
    x1: pin.x, y1: pin.lane === 'above' ? PIN_SIZE : box.height - PIN_SIZE,
    x2: (stops[i].time - start) / (end - start) * box.width, stops: pin.stops,
  })));
  ui.stems.attr('viewBox', `0 0 ${box.width} ${box.height}`);
  ui.stems.selectAll('line').data(stems).join('line')
    .attr('x1', d => d.x1).attr('y1', d => d.y1).attr('x2', d => d.x2)
    .attr('y2', d => d.y1 < middle ? middle - 7 : middle + 7);
  updatePins();
  if (Number.isFinite(focusedIndex)) {
    const pin = pinLayout.find(pin => pin.stops.includes(focusedIndex));
    /** @type {HTMLElement | null} */ (ui.pins.querySelector(`[data-stops="${pin?.stops.join(' ')}"]`))?.focus();
  }
}

/** Marks the current and the not yet seen events. */
function updatePins() {
  if (!lesson) return;
  const seen = progress().seen;
  const current = mode === 'explore' && !free ? stopIndex : -1;
  for (const button of /** @type {NodeListOf<HTMLButtonElement>} */ (ui.pins.querySelectorAll('.pin'))) {
    const indices = (button.dataset.stops ?? '').split(' ').map(Number);
    button.classList.toggle('current', indices.includes(current));
    const unseen = indices.filter(i => !seen.has(/** @type {Lesson} */ (lesson).stops[i].id)).length;
    button.classList.toggle('unseen', unseen > 0);
    if (unseen) button.setAttribute('aria-description', indices.length > 1 ? `${unseen} unvisited` : 'Unvisited');
    else button.removeAttribute('aria-description');
    if (indices.includes(current)) button.setAttribute('aria-current', 'step'); else button.removeAttribute('aria-current');
  }
  ui.stems.selectAll('line').classed('current', /** @param {any} d */ d => d.stops.includes(current));
}

let cluster = /** @type {{ trigger: HTMLButtonElement, pop: HTMLElement } | undefined} */ (undefined);

function closeCluster(restoreFocus = false) {
  if (!cluster) return;
  const { trigger, pop } = cluster;
  cluster = undefined;
  trigger.setAttribute('aria-expanded', 'false');
  if (restoreFocus) trigger.focus();
  pop.remove();
}

/** A cluster pin opens a row of its events. @param {HTMLButtonElement} button @param {number[]} indices */
function openCluster(button, indices) {
  if (cluster?.trigger === button) { closeCluster(true); return; }
  closeCluster();
  const pop = document.createElement('div');
  pop.className = 'pin-pop';
  pop.setAttribute('role', 'group');
  pop.setAttribute('aria-label', 'Events close together');
  for (const i of indices) {
    const stop = /** @type {Lesson} */ (lesson).stops[i];
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'pin';
    item.dataset.stops = String(i);
    item.textContent = `${formatYear(stop.time)} · ${stop.title}`;
    item.title = item.ariaLabel = `${formatYear(stop.time)}: ${stop.title}`;
    item.addEventListener('click', event => { event.stopPropagation(); closeCluster(true); showStop(i); });
    pop.append(item);
  }
  button.after(pop);
  cluster = { trigger: button, pop };
  button.setAttribute('aria-expanded', 'true');
  const left = Math.max(0, Math.min(button.offsetLeft, ui.pins.clientWidth - pop.offsetWidth));
  pop.style.left = `${left}px`;
  updatePins();
  fadeIn(pop);
  /** @type {HTMLElement} */ (pop.firstElementChild)?.focus();
}

ui.pins.addEventListener('click', event => {
  if (!lesson || mode !== 'explore') return;
  const target = /** @type {HTMLElement} */ (event.target);
  let button = /** @type {HTMLButtonElement | null} */ (target.closest('.pin'));
  if (!button) {
    // A click between pins goes to the nearest one in that lane.
    const box = ui.pins.getBoundingClientRect();
    const lane = event.clientY - box.top < box.height / 2 ? 'above' : 'below';
    const pin = nearestPin(pinLayout, event.clientX - box.left, lane);
    if (!pin) return;
    button = /** @type {HTMLButtonElement | null} */ (ui.pins.querySelector(`.pin[data-stops="${pin.stops.join(' ')}"]`));
    if (!button) return;
  }
  const indices = (button.dataset.stops ?? '').split(' ').map(Number);
  if (indices.length > 1) openCluster(button, indices);
  else showStop(indices[0]);
});
ui.pins.addEventListener('focusout', event => {
  if (cluster && !cluster.pop.contains(/** @type {Node | null} */ (event.relatedTarget))) closeCluster();
});
ui.pins.addEventListener('keydown', event => {
  if (event.key === 'Escape' && cluster) {
    event.stopPropagation();
    closeCluster(true);
  }
});
document.addEventListener('pointerdown', event => {
  if (cluster && !cluster.pop.contains(/** @type {Node} */ (event.target)) && event.target !== cluster.trigger) closeCluster();
});
new ResizeObserver(() => renderPins()).observe(ui.pins);

ui.time.addEventListener('input', () => {
  if (mode !== 'explore') return;
  flight?.stop();
  flight = undefined;
  moving = false;
  time = Number(ui.time.value);
  if (!free) {
    free = true;
    ui.back.hidden = false;
    ui.back.textContent = `Return to event ${stopIndex + 1}`;
    ui.timeline.dataset.free = 'true';
    setScene({ visible: null, labelled: null, emphasis: null, callout: null });
    updatePins();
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

/** @param {number} index @param {boolean} [animate] */
function showStop(index, animate = true) {
  if (!lesson) return;
  const stop = lesson.stops[index];
  stopIndex = index;
  free = false;
  if (document.activeElement === ui.back) ui.time.focus();
  ui.back.hidden = true;
  delete ui.timeline.dataset.free;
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
  const atStart = index === 0;
  const atEnd = index === lesson.stops.length - 1;
  const focused = document.activeElement;
  ui.prev.disabled = atStart;
  ui.next.disabled = atEnd;
  if (atEnd && focused === ui.next && !atStart) ui.prev.focus();
  if (atStart && focused === ui.prev && !atEnd) ui.next.focus();
  ui.prev.setAttribute('aria-label', index ? `Previous event: ${lesson.stops[index - 1].title}` : 'Previous event');
  ui.next.setAttribute('aria-label', index < lesson.stops.length - 1 ? `Next event: ${lesson.stops[index + 1].title}` : 'Next event');
  const focus = new Set(stop.focus);
  setScene({ visible: null, labelled: focus, emphasis: focus, callout: { key: `stop:${stop.id}`, stop, entity: stop.focus[0] } });
  const view = stopView(stop);
  if (animate) flyTo(view, stop.time);
  else { camera = view; time = stop.time; setZoom(camera.k); syncTimeline(); draw(); }
  store.append({ lesson: lessonId, stops: [stop.id], keys: [storyFact(lessonId, stop.id)] });
  updatePins();
  updateToggle();
}

ui.prev.addEventListener('click', () => showStop(Math.max(0, stopIndex - 1)));
ui.next.addEventListener('click', () => showStop(Math.min((lesson?.stops.length ?? 1) - 1, stopIndex + 1)));
ui.back.addEventListener('click', () => showStop(stopIndex));
addEventListener('keydown', event => {
  if (mode !== 'explore' || document.querySelector('dialog[open]') || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (![document.body, appElement, ui.prev, ui.next].includes(/** @type {HTMLElement} */ (event.target))) return;
  if (event.key === 'ArrowRight') ui.next.click();
  if (event.key === 'ArrowLeft') ui.prev.click();
});

/** Shows the practice button once enough events are seen; its first appearance draws the eye, once per story. */
function updateToggle() {
  if (!lesson) return;
  const known = new Set(lesson.stops.map(stop => stop.id));
  const seen = [...progress().seen.keys()].filter(id => known.has(id)).length;
  const show = mode === 'practice' || seen >= MIN_SEEN;
  const appearing = show && ui.toggle.hidden;
  ui.toggle.hidden = !show;
  ui.toggle.textContent = mode === 'practice' ? 'Exit practice' : 'Practice what you learned';
  ui.toggle.classList.toggle('exit', mode === 'practice');
  if (appearing && !lessonState?.get('practice-hinted')) {
    lessonState?.set('practice-hinted', true);
    if (!reducedMotion()) {
      ui.toggle.animate([
        { opacity: 0, transform: 'translateY(12px) scale(.8)' },
        { opacity: 1, transform: 'translateY(0) scale(1.08)', offset: 0.35 },
        { transform: 'scale(1)', offset: 0.5 },
        { transform: 'scale(1)', boxShadow: '0 0 0 0 #9a4a1f88', offset: 0.6 },
        { transform: 'scale(1)', boxShadow: '0 0 0 14px #9a4a1f00' },
      ], { duration: 1600, easing: 'ease-out' });
    }
  }
}

ui.toggle.addEventListener('click', () => {
  if (mode === 'practice') setExplore();
  else startPractice();
});

// --- Practice ---------------------------------------------------------------

/** @type {Exercise[]} */
let round = [];
let step = 0;
/** @type {number[]} */
let results = [];
/** The running exercise: what is answered, and how to check it. */
let run = /** @type {{ answered: boolean, place?: { stop: Stop, mode: PlaceMode, target: string }, sketch?: Sketch, check?: () => void } | undefined} */ (undefined);

const sketching = () => Boolean(run && !run.answered && run.place && run.place.mode !== 'point');
const placing = () => Boolean(run && !run.answered && run.place);

function setExplore() {
  if (daily) {
    // Back to the story the learner had chosen before the daily.
    useLesson(daily.home.id, daily.home.lesson);
    daily = undefined;
  }
  ui.daily.hidden = false;
  mode = 'explore';
  run = undefined;
  appElement.classList.remove('practising');
  mapElement.classList.remove('sketching');
  ui.explore.hidden = false;
  ui.practice.hidden = true;
  if (lesson) {
    showStop(stopIndex);
    ui.toggle.focus();
    requestAnimationFrame(renderPins);
  }
}

function startPractice() {
  if (!lesson) return;
  const since = Number(lessonState?.get('practice-started') ?? 0);
  lessonState?.set('practice-started', Date.now());
  round = buildRound({ story: lessonId, stops: lesson.stops, entities: lesson.entities, progress: progress(), since });
  step = 0;
  results = [];
  mode = 'practice';
  closeCluster();
  free = false;
  appElement.classList.add('practising');
  ui.explore.hidden = true;
  ui.practice.hidden = false;
  updateToggle();
  runStep();
}

/** @param {{ confirm?: string | false, redraw?: boolean, next?: string | false }} buttons */
function setActions({ confirm = false, redraw = false, next = false }) {
  ui.confirm.hidden = !confirm;
  ui.confirm.disabled = true;
  if (confirm) ui.confirm.textContent = confirm;
  ui.redraw.hidden = !redraw;
  ui.continue.hidden = !next;
  if (next) ui.continue.textContent = next;
}

/** @param {string} text @param {Stop} [stop] */
function setPrompt(text, stop) {
  const icon = stop && iconOf(stop);
  ui.prompt.replaceChildren(...(icon ? [icon] : []), Object.assign(document.createElement('span'), { textContent: text }));
}

function renderDots() {
  ui.roundStep.textContent = (daily ? `Today's challenge #${daily.number} · ` : '')
    + (step < round.length ? `Exercise ${step + 1} of ${round.length}` : 'Round done')
    + (daily && step < round.length ? ` · ${lesson?.title ?? ''}` : '');
  ui.roundDots.replaceChildren(...round.map((_, i) => {
    const dot = document.createElement('li');
    if (i === step) dot.className = 'current';
    else if (results[i] !== undefined) dot.className = results[i] >= PASS ? 'right' : 'wrong';
    return dot;
  }));
}

function runStep() {
  const story = daily && /** @type {DailyExercise | undefined} */ (round[step])?.story;
  if (daily && story && story !== lessonId) useLesson(story, /** @type {Lesson} */ (daily.lessons.get(story)));
  if (!lesson) return;
  run = { answered: false };
  mapElement.classList.remove('sketching');
  ui.exercise.replaceChildren();
  setActions({});
  renderDots();
  if (step >= round.length) { summary(); return; }
  const exercise = round[step];
  if (exercise.kind === 'order') askOrder(exercise.stops.map(stopById));
  else if (exercise.kind === 'what') askWhat(stopById(exercise.stop));
  else if (exercise.kind === 'year') askYear(stopById(exercise.stop));
  else if (exercise.kind === 'place') askPlace(stopById(exercise.stop), exercise.mode);
  ui.prompt.focus();
}

/**
 * Records an answer: one attempt per stop, the round's mark, and the feedback.
 * @param {Kind} kind @param {{ stop: Stop, score: number }[]} scores @param {string} feedback
 */
function answer(kind, scores, feedback) {
  if (!run) return;
  run.answered = true;
  mapElement.classList.remove('sketching');
  for (const { stop, score } of scores) {
    store.append({ lesson: lessonId, stops: [stop.id], keys: [factOf(kind, lessonId, stop.id)], score, exercise: kind, ...(daily ? { daily: daily.number } : {}) });
  }
  results[step] = scores.reduce((sum, { score }) => sum + score, 0) / scores.length;
  ui.prompt.replaceChildren(Object.assign(document.createElement('span'), { textContent: feedback }));
  setActions({ next: step === round.length - 1 ? 'Finish' : 'Next' });
  renderDots();
  ui.continue.focus();
}

ui.continue.addEventListener('click', () => { step++; runStep(); });
ui.confirm.addEventListener('click', () => run?.check?.());
ui.redraw.addEventListener('click', () => {
  if (!run?.sketch) return;
  run.sketch.points = [];
  ui.confirm.disabled = true;
  ui.redraw.hidden = true;
  setScene({ ...scene, sketch: undefined });
  ui.prompt.focus();
});

/** The map at a stop's moment, with its events emphasised. @param {Stop} stop @param {Partial<Scene>} [changes] */
function stopScene(stop, changes = {}) {
  const focus = new Set(stop.focus);
  return { visible: null, labelled: focus, emphasis: focus, callout: null, ...changes };
}

/** @param {Stop} stop */
const revealed = stop => ({ key: `exercise:${step}:${stop.id}`, stop, entity: stop.focus[0] });

/** 1. Order three events in time, by dragging them into slots. @param {Stop[]} stops */
function askOrder(stops) {
  setPrompt('Put these events in order, earliest first.');
  setScene({ visible: [], labelled: new Set(), emphasis: null, callout: null });
  const root = document.createElement('div');
  root.className = 'ordering';
  const pool = document.createElement('div');
  pool.className = 'pool';
  pool.setAttribute('aria-label', 'Events to place');
  const row = document.createElement('div');
  row.className = 'slots';
  const slots = ['Earliest', 'Middle', 'Latest'].map(label => {
    const element = document.createElement('div');
    element.className = 'slot';
    element.dataset.label = label;
    element.setAttribute('aria-label', label);
    return element;
  });
  row.append(...slots);
  const live = document.createElement('p');
  live.className = 'visually-hidden';
  live.setAttribute('aria-live', 'polite');
  live.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)';
  root.append(pool, row, live);
  ui.exercise.append(root);
  /** @type {Map<string, HTMLElement>} */
  const cards = new Map(stops.map(stop => {
    const card = document.createElement('div');
    card.className = 'card';
    card.dataset.id = stop.id;
    card.dataset.label = stop.core;
    const icon = iconOf(stop);
    const text = Object.assign(document.createElement('span'), { textContent: stop.core });
    const when = Object.assign(document.createElement('span'), { className: 'when', textContent: formatYear(stop.time) });
    card.append(icon ?? document.createElement('span'), text, when);
    card.setAttribute('aria-label', stop.core);
    return [stop.id, card];
  }));
  const ordering = createOrdering({
    pool, slots, cards,
    onChange: arrangement => { ui.confirm.disabled = arrangement.slots.includes(null); },
    announce: message => { live.textContent = message; },
  });
  setActions({ confirm: 'Check order' });
  if (run) run.check = () => {
    const placed = /** @type {string[]} */ (ordering.arrangement.slots);
    const correct = [...stops].sort((a, b) => a.time - b.time).map(stop => stop.id);
    ordering.lock();
    placed.forEach((id, i) => {
      const card = cards.get(id);
      if (!card) return;
      const right = id === correct[i];
      card.classList.add(right ? 'correct' : 'wrong');
      card.append(Object.assign(document.createElement('span'), { className: 'ordering-result', textContent: right ? 'Originally correct' : 'Originally misplaced' }));
    });
    root.classList.add('revealed');
    const right = placed.filter((id, i) => id === correct[i]).length;
    answer('order', stops.map(stop => ({ stop, score: placed.indexOf(stop.id) === correct.indexOf(stop.id) ? 1 : 0 })),
      right === 3 ? 'All three in the right order.' : `${right} of 3 in the right place. Here is the right order.`);
    setTimeout(() => ordering.show(correct), reducedMotion() ? 0 : 650);
  };
}

/** 2. What happened here in a year? @param {Stop} stop */
function askWhat(stop) {
  setPrompt(`What happened here in ${formatYear(stop.time)}?`);
  setScene(stopScene(stop, { labelled: new Set() }));
  flyTo(stopView(stop), stop.time);
  const answers = document.createElement('div');
  answers.className = 'answers';
  answers.append(...whatOptions(stop).map(option => {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: option });
    button.addEventListener('click', () => {
      if (run?.answered) return;
      const right = option === stop.core;
      for (const other of /** @type {NodeListOf<HTMLButtonElement>} */ (answers.querySelectorAll('button'))) {
        other.disabled = true;
        if (other.textContent === stop.core) {
          other.classList.add('correct');
          other.prepend('Correct: ');
        } else if (other === button) {
          other.classList.add('wrong');
          other.prepend('Your answer: ');
        }
      }
      setScene(stopScene(stop, { callout: revealed(stop) }));
      answer('what', [{ stop, score: right ? 1 : 0 }], right ? 'Yes.' : `Not quite. In ${formatYear(stop.time)}: ${stop.core}.`);
    });
    return button;
  }));
  ui.exercise.append(answers);
}

/** 3. When did it happen? Narrowed down block by block. @param {Stop} stop */
function askYear(stop) {
  if (!lesson) return;
  setPrompt(`When? ${stop.core}`, stop);
  // Labels can name years ("Kurultai of 1206"), so they wait for the answer.
  setScene(stopScene(stop, { labelled: new Set() }));
  flyTo(stopView(stop), stop.time);
  const stages = stagesFor(lesson.domain, stop.time, stop.precision);
  /** @type {number[]} */
  const wrong = stages.map(() => 0);
  const unitName = { 1000: 'Which millennium?', 100: 'Which century?', 10: 'Which decade?', 1: 'Which year?' };
  const finish = () => {
    const score = stagedScore(stages, wrong);
    const last = stages.at(-1);
    const when = stop.precision === 'year' || !last ? formatYear(stop.time) : `the ${last.blocks[correctBlock(last, stop.time)].label}`;
    setScene(stopScene(stop, { callout: revealed(stop) }));
    answer('year', [{ stop, score }], `${score >= PASS ? 'Yes' : 'Got there'}: ${when}.${wrong.some(Boolean) ? ` ${wrong.reduce((a, b) => a + b, 0)} wrong guesses on the way.` : ''}`);
  };
  const activeRun = run;
  /** @param {number} index */
  const showStage = index => {
    if (run !== activeRun) return;
    if (index >= stages.length) { finish(); return; }
    const stage = stages[index];
    const right = correctBlock(stage, stop.time);
    const element = document.createElement('div');
    element.className = 'stage';
    const label = Object.assign(document.createElement('p'), { className: 'stage-label', textContent: unitName[/** @type {1000 | 100 | 10 | 1} */ (stage.unit)] });
    label.style.margin = '0';
    const blocks = document.createElement('div');
    blocks.className = 'blocks';
    blocks.append(...stage.blocks.map((block, i) => {
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: block.label });
      button.addEventListener('click', () => {
        if (i !== right) {
          wrong[index]++;
          button.disabled = true;
          button.classList.add('out');
          // Three misses are enough: leave only the right block to pick.
          if (wrong[index] >= 3) {
            const buttons = /** @type {HTMLButtonElement[]} */ ([...blocks.querySelectorAll('button')]);
            for (const other of buttons) if (other !== buttons[right]) { other.disabled = true; other.classList.add('out'); }
            buttons[right].focus();
            return;
          }
          const enabled = [...blocks.querySelectorAll('button:not(:disabled)')];
          const next = enabled.find(other => button.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING);
          /** @type {HTMLButtonElement | undefined} */ (next ?? enabled.at(-1))?.focus();
          return;
        }
        button.classList.add('hit');
        button.append(' ✓');
        label.tabIndex = -1;
        label.focus();
        for (const other of /** @type {NodeListOf<HTMLButtonElement>} */ (blocks.querySelectorAll('button'))) other.disabled = true;
        setTimeout(() => {
          fadeOut(element, [{ opacity: 1 }, { opacity: 0, transform: 'translateY(-6px)' }], 140);
          setTimeout(() => showStage(index + 1), reducedMotion() ? 0 : 150);
        }, reducedMotion() ? 0 : 380);
      });
      return button;
    }));
    element.append(label, blocks);
    ui.exercise.append(element);
    fadeIn(element, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }]);
    if (index > 0) {
      label.tabIndex = -1;
      label.focus();
    }
  };
  showStage(0);
}

/** 4. Where? Tap a place, or sketch a region or a route. @param {Stop} stop @param {PlaceMode} placeMode */
function askPlace(stop, placeMode) {
  if (!lesson || !run) return;
  const target = /** @type {string} */ (stop.ask.place?.target);
  const entity = lesson.entities[target];
  run.place = { stop, mode: placeMode, target };
  time = stop.time;
  setScene({ visible: [], labelled: new Set(), emphasis: null, callout: null });
  // Frame the area loosely and off centre, so the view does not give it away.
  const bearing = Math.random() * 2 * Math.PI;
  /** @type {Camera} */
  let view;
  if (placeMode === 'point') {
    const [lon, lat] = /** @type {[number, number]} */ (entity.at);
    const offset = Math.random() * 12;
    view = { lon: lon + Math.cos(bearing) * offset, lat: lat + Math.sin(bearing) * offset * 0.6, k: Math.max(1, Math.min(MAX_ZOOM, Math.min(width, height) / 2 / Math.sin(0.42) / baseScale())) };
    setPrompt(`Tap where this was: ${entity.label} (${formatYear(stop.time)}).`, stop);
  } else {
    const fit = cameraFor(outline([target], stop.time), 2.2);
    const offset = Math.random() * 18 / Math.sqrt(fit.k);
    view = { ...fit, lon: fit.lon + Math.cos(bearing) * offset, lat: Math.max(-70, Math.min(70, fit.lat + Math.sin(bearing) * offset * 0.6)) };
    run.sketch = { mode: placeMode, points: [], closed: placeMode === 'region' };
    mapElement.classList.add('sketching');
    setPrompt(placeMode === 'region'
      ? `Sketch the ${entity.label} around ${formatYear(stop.time)}: draw its outline in one stroke.`
      : `Draw the ${entity.label} (${formatYear(stop.time)}) in one stroke.`, stop);
    setActions({ confirm: 'Check sketch' });
    run.check = () => checkSketch(stop, target);
  }
  flyTo(view, stop.time);
}

/** @param {Stop} stop @param {string} target */
function checkSketch(stop, target) {
  if (!lesson || !run?.sketch) return;
  const entity = lesson.entities[target];
  const drawn = simplify(run.sketch.points);
  const after = stopScene(stop, { visible: [target], labelled: new Set([target]), emphasis: new Set([target]), callout: revealed(stop), sketch: run.sketch });
  if (run.sketch.mode === 'region') {
    const rings = liveShape(shapeAt(/** @type {any} */ (prepared.get(target)?.frames), stop.time)).flat();
    const result = regionScore(drawn, rings);
    setScene(after);
    answer('place', [{ stop, score: result.score }],
      `${result.score >= PASS ? 'Good' : 'Not quite'}: your outline overlaps ${Math.round(result.iou * 100)}% with the ${entity.label} and covers ${Math.round(result.coverage * 100)}% of it.`);
  } else {
    const line = smooth(resolvePath(/** @type {any[]} */ (entity.path), lesson.entities), false);
    const result = routeScore(drawn, line, entity.directed);
    setScene(after);
    answer('place', [{ stop, score: result.score }],
      `${result.score >= PASS ? 'Good' : 'Not quite'}: at its farthest, your line is about ${Math.round(result.offsetKm)} km from the route.`);
  }
}

/** Screen point to lon/lat on the front of the globe. @param {PointerEvent | MouseEvent} event @returns {LonLat | undefined} */
function lonLatAt(event) {
  const box = mapElement.getBoundingClientRect();
  const lonLat = projection.invert?.([event.clientX - box.left, event.clientY - box.top]);
  return lonLat && Number.isFinite(lonLat[0]) && onFront(lonLat) ? lonLat : undefined;
}

/** @type {{ pointer: number, last: [number, number] } | undefined} */
let stroke;
mapElement.addEventListener('pointerdown', event => {
  if (!sketching() || !run?.sketch) return;
  if (stroke) { stroke = undefined; run.sketch.points = []; draw(); return; } // A second finger: pinch, not a stroke.
  if (event.button || (event.target instanceof Element && event.target.closest('button'))) return;
  const at = lonLatAt(event);
  if (!at) return;
  stroke = { pointer: event.pointerId, last: [event.clientX, event.clientY] };
  mapElement.setPointerCapture(event.pointerId);
  run.sketch.points = [at];
  ui.confirm.disabled = true;
  setScene({ ...scene, sketch: run.sketch });
});
mapElement.addEventListener('pointermove', event => {
  if (!stroke || event.pointerId !== stroke.pointer || !run?.sketch) return;
  if (Math.hypot(event.clientX - stroke.last[0], event.clientY - stroke.last[1]) < 3) return;
  const at = lonLatAt(event);
  if (!at) return;
  stroke.last = [event.clientX, event.clientY];
  run.sketch.points.push(at);
  draw();
});
/** @param {PointerEvent} event */
const endStroke = event => {
  if (!stroke || event.pointerId !== stroke.pointer || !run?.sketch) return;
  stroke = undefined;
  const enough = run.sketch.points.length >= (run.sketch.mode === 'region' ? 6 : 3);
  if (!enough) run.sketch.points = [];
  ui.confirm.disabled = !enough;
  ui.redraw.hidden = !enough;
  draw();
};
mapElement.addEventListener('pointerup', endStroke);
mapElement.addEventListener('pointercancel', endStroke);

mapElement.addEventListener('click', event => {
  if (!lesson || !run || run.answered || run.place?.mode !== 'point') return;
  const at = lonLatAt(event);
  if (!at) return;
  const { stop, target } = run.place;
  const entity = lesson.entities[target];
  const tolerance = Math.max(150, /** @type {number} */ (entity.radius) * 3);
  const km = distanceKm(at, /** @type {[number, number]} */ (entity.at));
  const score = toleranceScore(km, tolerance);
  setScene(stopScene(stop, { visible: [target], labelled: new Set([target]), emphasis: new Set([target]), callout: revealed(stop), guess: at }));
  answer('place', [{ stop, score }], `${score >= PASS ? 'Close enough' : 'Not quite'}: ${Math.round(km)} km from ${entity.label}.`);
});

function summary() {
  run = undefined;
  if (daily) { dailySummary(daily); return; }
  const right = results.filter(score => score >= PASS).length;
  setPrompt(`Round done: ${right} of ${round.length} right.`);
  const more = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Practice more' });
  more.addEventListener('click', startPractice);
  const back = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Back to explore' });
  back.addEventListener('click', setExplore);
  const row = document.createElement('div');
  row.className = 'answers';
  row.append(more, back);
  ui.exercise.append(row);
  more.focus();
}

// --- Loading ----------------------------------------------------------------

// The base map and reference layer are context: without them, a copied view
// still shows the story on a plain globe.
const begin = () => datasetSession({
  slots: { lesson: 'required', base: 'optional', reference: 'optional' },
  async load({ lesson: lessonPack, base, reference }) {
    const optional = (/** @type {Promise<any> | undefined} */ pending) => pending?.catch(error => { console.warn(error); return undefined; });
    const [data, coarse, points, practiced] = await Promise.all([/** @type {import('theadoc').Pack} */ (lessonPack).json('lesson.json'),
      optional(base?.json('110m.json')), optional(reference?.json('points.json')), query({ ns: 'wikidata', limit: 500 })]);
    return { id: lessons.current, lesson: /** @type {Lesson} */ (data), base, coarse, points, practiced };
  },
  start(data, scoped) {
    daily = undefined;
    ui.daily.hidden = false;
    useLesson(data.id, data.lesson);
    lessonState = scoped;
    baseMap.use(data.base, data.coarse);
    capitals = data.points ?? [];
    recentPlaces = new Map(data.practiced.map(({ ref, effort }) => [ref.slice('wikidata:'.length), effort]));
    renderLayers();
    const saved = Number(scoped.get('stop'));
    stopIndex = Number.isInteger(saved) && saved >= 0 && saved < data.lesson.stops.length ? saved : 0;
    ui.toggle.hidden = true;
    mode = 'explore';
    run = undefined;
    appElement.classList.remove('practising');
    ui.explore.hidden = false;
    ui.practice.hidden = true;
    renderPins();
    showStop(stopIndex, false);
    if (wantDaily) void startDaily();
  },
  onStatus(status) {
    if (status.state === 'loading') {
      ui.stopCore.textContent = '';
      ui.stopText.textContent = 'Loading…';
    } else if (status.state === 'error') {
      ui.stopText.replaceChildren(loadProblem(status, 'Could not load the story.'));
    }
  },
});

/** @type {ReturnType<typeof begin> | undefined} */
let session;
void datasetSetup('lesson', mode => {
  if (mode === 'daily') wantDaily = true;
  // The same story again: nothing reloads, so start the daily here.
  if (session && wantDaily && lesson && lessons.current === lessonId) void startDaily();
  session ??= begin();
});

// --- Daily ------------------------------------------------------------------

/**
 * @typedef {Exercise & { story: string }} DailyExercise
 * @typedef {{ number: number, lessons: Map<string, Lesson>, home: { id: string, lesson: Lesson }, startedAt: number }} Daily
 */

/** The daily being played: today's exercises across stories. @type {Daily | undefined} */
let daily;
/** Start the daily once a story is loaded: asked for by link or from setup. */
let wantDaily = dailyRequested();

/** Makes a story the one the map draws and the exercises ask about. @param {string} id @param {Lesson} next */
function useLesson(id, next) {
  lesson = next;
  lessonId = id;
  prepared = prepare(lesson.entities);
  labelCache.clear();
  ui.draftNote.hidden = lesson.reviewed;
  ui.time.min = String(lesson.domain[0]);
  ui.time.max = String(lesson.domain[1]);
  if (lessonState) renderLayers();
}

/** Today's five exercises from a few stories, the same for everyone: seeded by the day, never by history. */
async function startDaily() {
  wantDaily = false;
  if (!lesson || daily) return;
  const home = { id: lessonId, lesson };
  const { number, key } = today();
  const played = playedDaily(store.read(), number);
  if (played) { enterPractice(); showDailyResult(played); return; }
  const random = seeded(`history-map/${key}`);
  const ids = dailyStories(lessons.options.map(option => option.id), random);
  ui.daily.disabled = true;
  try {
    const loaded = await Promise.all(ids.map(async id => /** @type {Lesson} */ (id === home.id ? home.lesson
      : await (await lessons.load(id)).json('lesson.json'))));
    if (lesson !== home.lesson || daily) return;
    round = dailyRound({ stories: ids.map((id, i) => ({ id, stops: loaded[i].stops, entities: loaded[i].entities })), random });
    daily = { number, lessons: new Map(ids.map((id, i) => [id, loaded[i]])), home, startedAt: performance.now() };
  } catch (error) {
    console.warn(error);
    ui.stopText.replaceChildren(loadProblem({ state: 'error', error: error instanceof Error ? error : new Error(String(error)), slot: lessons, id: ids[0], retry: () => void startDaily() }, 'Could not load today’s challenge.'));
    return;
  } finally {
    ui.daily.disabled = false;
  }
  step = 0;
  results = [];
  enterPractice();
  runStep();
}
ui.daily.addEventListener('click', () => void startDaily());

/** Switches the panel to practice, as for a practice round. */
function enterPractice() {
  mode = 'practice';
  closeCluster();
  free = false;
  appElement.classList.add('practising');
  ui.explore.hidden = true;
  ui.practice.hidden = false;
  ui.daily.hidden = true;
  updateToggle();
}

const DAILY_CELLS = (/** @type {number} */ score) => score >= PASS ? '🟩' : score > 0 ? '🟨' : '🟥';

/** @param {Daily} done */
function dailySummary(done) {
  /** @type {import('theadoc/daily').DailyResult} */
  const result = {
    number: done.number, score: results.filter(score => score >= PASS).length, max: round.length,
    seconds: Math.round((performance.now() - done.startedAt) / 100) / 10, cells: results.map(DAILY_CELLS).join(''),
  };
  store.append({ daily: result });
  showDailyResult(result);
}

/** @param {import('theadoc/daily').DailyResult} result */
function showDailyResult(result) {
  run = undefined;
  ui.roundStep.textContent = `Today's challenge #${result.number}`;
  ui.roundDots.replaceChildren();
  setActions({});
  setPrompt(`${result.score} of ${result.max} right. ${result.cells}`);
  ui.exercise.replaceChildren();
  const back = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Back to explore' });
  back.addEventListener('click', setExplore);
  const row = document.createElement('div');
  row.className = 'answers';
  row.append(shareButton(shareText({ title: 'History Map', ...result, slots: { lesson: daily?.home.id ?? lessonId } })), back);
  ui.exercise.append(row);
  back.focus();
}
