import { geoCentroid, geoDistance, geoInterpolate, geoOrthographic, geoPath, pointers, select, zoom, zoomIdentity } from 'd3';
import { datasetSession, history, learn, loadProblem, slot } from 'theadoc';
import { captureStroke, createBaseMap, regionScore } from 'theadoc/globe';
import { isDue } from 'theadoc/srs';

/** The share of a region's outline a sketch must match to count as recalled. */
const RECALLED = 0.5;
import { chooseRound, introduce, replay } from './round.mjs';

/**
 * @typedef {[number, number]} Coordinate
 * @typedef {{ id: string, name: string, note: string, source: string, ring: Coordinate[] }} Region
 * `hideBorders` leaves out country borders while drawing, where they would give
 * the answer away. `hint` says what the topic's outlines cover.
 * @typedef {{ frame: [Coordinate, Coordinate], regions: Region[], languageAreas: boolean, hideBorders?: boolean, hint?: string }} Topic
 * @typedef {{ region: Region, position: Coordinate, color: string }} Outline
 * @typedef {{ center: Coordinate, k: number }} Camera
 * @typedef {'loading' | 'study' | 'draw' | 'feedback' | 'summary' | 'waiting'} Phase
 */

/** @template {HTMLElement} T @param {string} id @returns {T} */
const node = id => /** @type {T} */ (document.getElementById(id));
const map = node('map');
const context = /** @type {CanvasRenderingContext2D} */ (/** @type {HTMLCanvasElement} */ (node('base')).getContext('2d'));
const overlay = select(/** @type {SVGSVGElement} */ (document.querySelector('#overlay')));
const regionsLayer = overlay.append('g');
const sketchesLayer = overlay.append('g');
const labelsLayer = overlay.append('g');
const ui = {
  topic: /** @type {HTMLSelectElement} */ (node('topic')),
  heading: node('heading'), step: node('step'), message: node('message'), list: node('study-list'),
  actions: node('actions'), primary: /** @type {HTMLButtonElement} */ (node('primary')), redraw: node('redraw'),
  metrics: node('metrics'), legend: node('legend'), feedback: { overlap: node('overlap'), size: node('size'), shape: node('shape') },
  sources: /** @type {HTMLDetailsElement} */ (node('sources')), sourceList: node('source-list'), move: node('move'),
};

const topicSlot = slot('topic');
ui.topic.replaceChildren(...topicSlot.options.map(option => new Option(option.title, option.id)));
ui.topic.value = topicSlot.current;
ui.topic.addEventListener('change', () => topicSlot.select(ui.topic.value));
topicSlot.onChange(() => { ui.topic.value = topicSlot.current; });

const PALETTE = { ocean: '#b6d8e2', land: '#f0eddd', coast: '#718e95', river: '#6b9eb1' };
const STUDY_COLORS = ['#176b59', '#934624', '#4e4b98', '#9d385b'];
const ANSWER_COLOR = '#226b59';
const MAX_ZOOM = 42;
const projection = geoOrthographic().clipAngle(90).precision(0.5);
const path = geoPath(projection);
const baseMap = createBaseMap(draw);
/** @type {import('geojson').MultiLineString | undefined} */
let borders;
let width = 0, height = 0;
const baseScale = () => Math.min(width, height) * 0.46;
/** @type {Camera} */
let camera = { center: [79, 21], k: 1 };
let moving = false;
let resetting = false;
let previous = zoomIdentity;

/** @type {Topic | undefined} */
let topic;
let topicId = '';
/** @type {Map<string, Region>} */
let regions = new Map();
/** @type {Phase} */
let phase = 'loading';
/** @type {Outline[]} */
let outlines = [];
/** @type {string[]} */
let studied = [];
/** @type {string[]} */
let round = [];
/** @type {number[]} */
let results = [];
let index = 0;
let movingMap = false;
let complete = false;
let focus = '';
let reviewTimer = 0;
/** @type {{ points: Coordinate[], closed: boolean }} */
let sketch = { points: [], closed: true };

/** @type {import('d3').Selection<Element, unknown, null, undefined>} */
const selection = select(/** @type {Element} */ (map));
const zoomBehavior = zoom()
  .scaleExtent([1, MAX_ZOOM])
  .filter(event => {
    if (event.button || event.target.closest?.('button')) return false;
    return !drawing() || event.type === 'wheel' || (event.touches?.length ?? 0) > 1;
  })
  .on('start', event => { moving = Boolean(event.sourceEvent); })
  .on('zoom', event => {
    const next = event.transform;
    if (!resetting) {
      if (next.k !== previous.k) {
        const points = event.sourceEvent ? pointers(event.sourceEvent, map) : [];
        const at = points.length
          ? /** @type {Coordinate} */ ([points.reduce((sum, p) => sum + p[0], 0) / points.length, points.reduce((sum, p) => sum + p[1], 0) / points.length])
          : /** @type {Coordinate} */ ([width / 2, height / 2]);
        const place = projection.invert?.(at);
        if (place && onFront(place)) camera.center = geoInterpolate(camera.center, place)(1 - previous.k / next.k);
      } else {
        panBy(next.x - previous.x, next.y - previous.y);
      }
    }
    camera.k = next.k;
    previous = next;
    draw();
  })
  .on('end', () => { moving = false; draw(); });
selection.call(zoomBehavior).on('dblclick.zoom', null);

const drawing = () => phase === 'draw' && !movingMap;
/** @param {Coordinate} position */
const onFront = position => position.every(Number.isFinite) && geoDistance(camera.center, position) < Math.PI / 2;

/** @param {number} dx @param {number} dy */
function panBy(dx, dy) {
  const degrees = 180 / Math.PI / (baseScale() * camera.k);
  const [lon, lat] = camera.center;
  camera.center = [lon - dx * degrees, Math.max(-85, Math.min(85, lat + dy * degrees))];
}

/** @param {Camera} next */
function setCamera(next) {
  camera = next;
  resetting = true;
  selection.call(zoomBehavior.transform, zoomIdentity.scale(next.k));
  resetting = false;
}

/** @param {Coordinate[]} points @param {number} margin */
function fit(points, margin) {
  if (!width || !height || !points.length) return;
  const xs = points.map(p => p[0]);
  const ys = points.map(p => p[1]);
  /** @type {Coordinate} */
  const center = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const unit = geoOrthographic().rotate([-center[0], -center[1]]).scale(1).translate([0, 0]);
  const offsets = points.map(point => /** @type {Coordinate} */ (unit(point)));
  const x = Math.max(0.001, ...offsets.map(point => Math.abs(point[0])));
  const y = Math.max(0.001, ...offsets.map(point => Math.abs(point[1])));
  const wanted = Math.min(width * 0.5 / x, height * 0.5 / y) / margin;
  setCamera({ center, k: Math.max(1, Math.min(MAX_ZOOM, wanted / baseScale())) });
}

function resetMap() {
  if (!topic) return;
  if (phase === 'study' && outlines.length) {
    focus = '';
    updateStudyFocus();
    fit(outlines.flatMap(outline => outline.region.ring), 1.4);
  } else {
    const [[west, south], [east, north]] = topic.frame;
    fit([[west, south], [west, north], [east, south], [east, north]], 1.16);
  }
}

node('zoom-in').onclick = () => selection.call(zoomBehavior.scaleBy, 1.5);
node('zoom-out').onclick = () => selection.call(zoomBehavior.scaleBy, 1 / 1.5);
node('reset').onclick = resetMap;

map.addEventListener('keydown', event => {
  if (event.target !== map) return;
  const shifts = /** @type {Record<string, Coordinate>} */ ({ ArrowUp: [0, 32], ArrowDown: [0, -32], ArrowLeft: [32, 0], ArrowRight: [-32, 0] });
  const shift = shifts[event.key];
  if (!shift) return;
  event.preventDefault();
  panBy(...shift);
  draw();
});

new ResizeObserver(() => {
  const first = !width || !height;
  width = map.clientWidth;
  height = map.clientHeight;
  overlay.attr('viewBox', `0 0 ${width} ${height}`);
  if (first && topic) resetMap();
  else draw();
}).observe(map);

/** @param {import('d3').GeoPath<any, any>} canvasPath */
function drawBorders(canvasPath) {
  if (!borders) return;
  context.beginPath();
  canvasPath(borders);
  context.strokeStyle = '#65797599';
  context.lineWidth = 0.85;
  context.stroke();
}

/** Country outline linework simplified for the topic-wide view. @param {import('geojson').FeatureCollection} data */
function countryLines(data) {
  const coordinates = data.features.flatMap(({ geometry }) => {
    if (geometry?.type === 'Polygon') return [geometry.coordinates[0]];
    if (geometry?.type === 'MultiPolygon') return geometry.coordinates.map(polygon => polygon[0]);
    return [];
  }).map(ring => ring.map(([lon, lat]) => [Math.round(lon * 20) / 20, Math.round(lat * 20) / 20])
    .filter(([lon, lat], i, all) => !i || lon !== all[i - 1][0] || lat !== all[i - 1][1]))
    .filter(ring => ring.length > 3);
  return /** @type {import('geojson').MultiLineString} */ ({ type: 'MultiLineString', coordinates });
}

/** @param {Region} region @returns {import('geojson').Polygon} */
const polygon = region => ({ type: 'Polygon', coordinates: [region.ring] });

function draw() {
  if (!width || !height) return;
  const [lon, lat] = camera.center;
  projection.translate([width / 2, height / 2]).scale(baseScale() * camera.k).rotate([-lon, -lat]);
  baseMap.draw(context, projection, { width, height, moving, palette: PALETTE,
    overLand: phase === 'draw' && topic?.hideBorders ? undefined : drawBorders });
  regionsLayer.selectAll('path').data(outlines).join('path')
    .attr('class', ({ region }) => region.id === focus ? 'region focused' : 'region')
    .attr('fill', entry => entry.color).attr('stroke', entry => entry.color)
    .attr('d', ({ region }) => path(polygon(region)));
  const strokes = sketch.points.length > 1 ? [sketch] : [];
  sketchesLayer.selectAll('path').data(strokes).join('path')
    .attr('class', 'sketch')
    .attr('d', ({ points }) => path({ type: 'LineString', coordinates: [...points, points[0]] }));
  const labels = outlines
    .filter(entry => (!focus || entry.region.id === focus) && onFront(entry.position))
    .map(entry => ({ name: entry.region.name, at: /** @type {Coordinate} */ (projection(entry.position)) }))
    .filter(({ at: [x, y] }) => x > 16 && x < width - 16 && y > 18 && y < height - 12);
  labelsLayer.selectAll('text').data(labels).join('text')
    .attr('x', ({ at }) => at[0]).attr('y', ({ at }) => at[1]).text(label => label.name);
}

const stroke = captureStroke(map, {
  current: () => drawing() ? sketch : undefined,
  coordinate(event) {
    const box = map.getBoundingClientRect();
    const at = projection.invert?.([event.clientX - box.left, event.clientY - box.top]);
    return at && onFront(at) ? at : undefined;
  },
  update(_sketch, finished) {
    complete = finished;
    ui.primary.disabled = !complete;
    ui.redraw.hidden = !complete;
    draw();
  },
});

/** @param {boolean} enabled */
function moveMap(enabled) {
  if (enabled) stroke.cancel();
  movingMap = enabled;
  map.classList.toggle('sketching', drawing());
  ui.move.hidden = phase !== 'draw';
  ui.move.textContent = movingMap ? 'Draw outline' : 'Move map';
}

/** @param {Region} region @param {string} color @returns {Outline} */
const outlineOf = (region, color) => ({ region, color, position: geoCentroid(polygon(region)) });

/** @param {Region[]} items */
function sourcesFor(items) {
  const links = new Map(items.map(region => [region.source, topic?.languageAreas ? region.name : 'Natural Earth boundaries']));
  ui.sources.open = false;
  ui.sources.hidden = !links.size;
  ui.sourceList.replaceChildren(...Array.from(links, ([source, name]) => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = source;
    link.textContent = name;
    link.target = '_blank';
    link.rel = 'noopener';
    item.append(link);
    return item;
  }));
}

function updateStudyFocus() {
  for (const button of ui.list.querySelectorAll('button')) {
    const selected = button.dataset.region === focus;
    button.setAttribute('aria-pressed', String(selected));
    const note = /** @type {HTMLElement} */ (button.querySelector('.note'));
    note.hidden = !selected;
  }
}

/** @param {Outline} outline */
function studyItem({ region, color }) {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.region = region.id;
  const name = document.createElement('strong');
  name.textContent = region.name;
  const swatch = document.createElement('span');
  swatch.className = 'swatch';
  swatch.style.setProperty('--swatch', color);
  const note = document.createElement('span');
  note.className = 'note';
  note.textContent = region.note;
  note.hidden = true;
  button.append(swatch, name, note);
  button.onclick = () => {
    if (focus === region.id) { resetMap(); return; }
    focus = region.id;
    updateStudyFocus();
    fit(region.ring, 1.55);
  };
  item.append(button);
  return item;
}

/** @param {string} text */
const withHint = text => topic?.hint ? `${text} ${topic.hint}` : text;

/** @param {Phase} next */
function setPhase(next) {
  clearTimeout(reviewTimer);
  stroke.cancel();
  phase = next;
  ui.step.hidden = true;
  ui.list.hidden = true;
  ui.list.replaceChildren();
  ui.metrics.hidden = true;
  ui.legend.hidden = true;
  ui.redraw.hidden = true;
  ui.actions.hidden = next === 'loading' || next === 'waiting';
  ui.primary.disabled = false;
  ui.message.replaceChildren();
  sourcesFor([]);
  moveMap(false);
  focus = '';
  outlines = [];
  if (next !== 'feedback') {
    sketch = { points: [], closed: true };
    complete = false;
  }
}

/** @param {boolean} [focusHeading] */
function study(focusHeading = false) {
  if (!topic) return;
  const ids = [...regions.keys()];
  const cards = replay(history(), topicId);
  const now = new Date();
  studied = introduce(ids, cards);
  const due = ids.some(id => isDue(cards.get(id), now));
  if (!studied.length && !due) {
    setPhase('waiting');
    ui.heading.textContent = 'You’re caught up';
    const next = Math.min(...ids.map(id => cards.get(id)?.due.getTime() ?? Infinity));
    if (Number.isFinite(next)) {
      ui.message.textContent = `Next review ${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(next)}.`;
      reviewTimer = window.setTimeout(study, Math.max(100, Math.min(next - Date.now(), 2_147_483_647)));
    }
  } else {
    setPhase('study');
    if (studied.length) {
      ui.heading.textContent = 'Study these regions';
      ui.message.textContent = topic.languageAreas
        ? 'Approximate traditional language areas. Select a language to zoom in.'
        : withHint('Select a region to take a closer look.');
      outlines = studied.map((id, i) => outlineOf(/** @type {Region} */ (regions.get(id)), STUDY_COLORS[i]));
      ui.list.replaceChildren(...outlines.map(studyItem));
      ui.list.hidden = false;
      sourcesFor(outlines.map(entry => entry.region));
      updateStudyFocus();
    } else {
      ui.heading.textContent = 'Review due regions';
      ui.message.textContent = 'Draw regions you’ve practiced before.';
    }
    ui.primary.textContent = studied.length ? 'Got it, Practice' : 'Start review';
  }
  resetMap();
  if (focusHeading) ui.heading.focus();
}

function beginRound() {
  round = chooseRound([...regions.keys()], studied, replay(history(), topicId));
  if (!round.length) { study(true); return; }
  index = 0;
  results = [];
  exercise();
}

function exercise() {
  if (index >= round.length) {
    setPhase('summary');
    ui.heading.textContent = 'Round complete';
    ui.message.textContent = `${results.filter(score => score > 0).length} of ${round.length} sketches recalled.`;
    ui.primary.textContent = 'Next round';
  } else {
    setPhase('draw');
    const region = /** @type {Region} */ (regions.get(round[index]));
    ui.heading.textContent = topic?.languageAreas ? `Draw the area for ${region.name}` : `Draw ${region.name}`;
    ui.message.textContent = withHint('Draw the outline in one stroke.');
    ui.step.textContent = `Exercise ${index + 1} of ${round.length}`;
    ui.step.hidden = false;
    ui.primary.textContent = 'Check sketch';
    ui.primary.disabled = true;
  }
  resetMap();
  ui.heading.focus();
}

function check() {
  if (!complete) return;
  const region = /** @type {Region} */ (regions.get(round[index]));
  const result = regionScore(sketch.points, [region.ring]);
  const score = result.score >= RECALLED ? 1 : -2;
  learn({ score, data: { topic: topicId, region: region.id } });
  results.push(score);

  setPhase('feedback');
  outlines = [outlineOf(region, ANSWER_COLOR)];
  ui.step.hidden = false;
  ui.heading.textContent = region.name;
  ui.message.textContent = result.score >= RECALLED ? 'Good recall.' : 'Compare your sketch with the reference.';
  ui.feedback.overlap.textContent = Math.round(result.iou * 100) + '%';
  ui.feedback.size.textContent = Math.round(result.size * 100) + '%';
  ui.feedback.shape.textContent = Math.round(result.shape * 100) + '%';
  ui.metrics.hidden = false;
  ui.legend.hidden = false;
  sourcesFor([region]);
  ui.primary.textContent = index + 1 === round.length ? 'Finish round' : 'Next exercise';
  const nearby = sketch.points.filter(point => geoDistance(point, outlines[0].position) < Math.PI / 4);
  fit([...region.ring, ...nearby], 1.35);
  ui.primary.focus();
}

ui.primary.onclick = () => {
  if (phase === 'study') beginRound();
  else if (phase === 'draw') check();
  else if (phase === 'feedback') { index++; exercise(); }
  else if (phase === 'summary') study(true);
};

ui.redraw.onclick = () => {
  sketch.points = [];
  complete = false;
  ui.redraw.hidden = true;
  ui.primary.disabled = true;
  moveMap(false);
  map.focus();
  draw();
};

ui.move.onclick = () => moveMap(!movingMap);

datasetSession({
  slots: { topic: 'required', base: 'optional', borders: 'optional' },
  async load({ topic: pack, base, borders: bordersPack }) {
    const [data, coast, countries] = await Promise.all([
      /** @type {import('theadoc').Pack} */ (pack).json('regions.json'),
      base?.json('110m.json').catch(() => undefined),
      bordersPack?.json('map.geo.json').catch(() => undefined),
    ]);
    return { data: /** @type {Topic} */ (data), id: topicSlot.current, base, coast, countries };
  },
  start({ data, id, base, coast, countries }) {
    topic = data;
    topicId = id;
    regions = new Map(topic.regions.map(region => [region.id, region]));
    borders = countries ? countryLines(countries) : undefined;
    baseMap.use(base, coast);
    study();
  },
  onStatus(status) {
    if (status.state === 'loading') {
      setPhase('loading');
      topic = undefined;
      ui.heading.textContent = 'Loading map…';
      draw();
    } else if (status.state === 'error') {
      ui.heading.textContent = 'Could not load topic';
      ui.message.replaceChildren(loadProblem(status, 'Could not load these regions.'));
    }
  },
});
