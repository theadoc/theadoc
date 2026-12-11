import { history, historyReady, learn, slot, state } from 'theadoc';
import { createFollower } from './callout.mjs';
import { decodeMesh } from './atlas.mjs';
import { addConfusion, family, indexAtlas, locationLine, makeQuestion, nameOf } from './questions.mjs';
import { ladderLevel, pickStep, replay } from './scheduler.mjs';
import { createSliceZoom, renderSlice } from './slices.mjs';
import { COLORS, createViewer, hasWebGL } from './viewer.mjs';

/**
 * @typedef {import('./questions.mjs').Region & { mesh?: import('./atlas.mjs').PartRange[] }} Region
 * @typedef {import('./viewer.mjs').Tracked} Tracked
 * @typedef {{ left: number, top: number, right: number, bottom: number }} Rect
 * @typedef {{ id: string, statement: string, tier: string, reviewed: boolean, attribution: string[], quote: string,
 *   locator: string, source: { name: string, url: string }, year?: number }} Fact
 * @typedef {{ title: string, topic: string, groups: { id: string, title: string, regions: string[] }[],
 *   core: Record<string, { text: string, reviewed: boolean }>,
 *   glosses: Record<string, { term: string, language: string, meaning: string, source: { name: string, url: string }, reviewed: boolean }>,
 *   facts: Record<string, Fact[]> }} Lesson
 */

const node = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const ui = {
  stage: node('stage'), three: node('three'), slice: node('slice'), note: node('stage-note'), legend: node('legend'),
  answers: node('answers'), zoom: /** @type {HTMLElement} */ (document.querySelector('.zoom')),
  callout: node('callout'), calloutName: node('callout-name'), calloutCore: node('callout-core'), calloutWhere: node('callout-where'),
  extras: node('callout-extras'), leader: node('leader'),
  source: /** @type {HTMLDialogElement} */ (node('source')), sourceBody: node('source-body'),
  zoomIn: node('zoom-in'), zoomOut: node('zoom-out'), zoomReset: node('zoom-reset'),
  sheet: node('sheet'), sheetHandle: node('sheet-handle'),
};
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
/** On narrow screens the card docks to the bottom and does not follow the region. */
const docked = matchMedia('(max-width: 640px)');
/** Pause after a right answer before the next exercise, in ms. */
const ADVANCE_DELAY = 700;
/** Pause after a right answer when the options carry facts, so their sources can be opened, in ms. */
const FACT_ADVANCE_DELAY = 2500;
/** Facts shown with a new region; the rest stay in the dataset. */
const FACTS_SHOWN = 2;

/** @type {Lesson} */
let lesson;
/** @type {Map<string, Region>} */
let regions = new Map();
/** @type {ReturnType<typeof indexAtlas>} */
let atlas;
/** @type {string[]} */
let anchors = [];
/** @type {any} */
let sliceIndex;
/** @type {import('theadoc').Pack} */
let atlasPack;
/** @type {ReturnType<typeof createViewer> | null} */
let viewer = null;
/** @type {Map<string, string>} */
/** Regions whose facts the build declared. */
const declared = new Set();
/** The last regions asked, so the same one does not come twice in a row. @type {string[]} */
let recent = [];
/** @type {((region: string) => void) | null} */
let pickHandler = null;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let advanceTimer;

const progress = () => replay(history());
const expand = (/** @type {string} */ id) => regions.get(id)?.members ?? [id];
const label = (/** @type {string} */ id) => regions.get(id)?.label ?? id;
const hasFacts = (/** @type {string} */ id) => Boolean(lesson.facts[id]?.length);
const coreOf = (/** @type {string} */ id) => lesson.core[id]?.text ?? '';
/** "relays signals" → "Relays signals." @param {string} line */
const sentence = line => `${line[0].toUpperCase()}${line.slice(1)}.`;
const available = (/** @type {string} */ id) => {
  if (!declared.has(id)) return false;
  return Boolean(viewer) || Object.keys(regions.get(id)?.slices ?? {}).length > 0;
};

/** @param {{ swatch: string, text: string }[]} items */
function setLegend(items) {
  ui.legend.replaceChildren(...items.map(({ swatch, text }) => {
    const span = document.createElement('span');
    span.style.setProperty('--swatch', swatch);
    span.textContent = text;
    return span;
  }));
}

/** @param {boolean} on */
function anchorLegend(on) {
  return on ? [{ swatch: '#4f9fe0', text: 'ventricles' }, { swatch: '#e9e2cf', text: 'corpus callosum' }, { swatch: '#a08f84', text: 'brainstem' }] : [];
}

/** A status line on the stage, for when there is no exercise to show. @param {string} text */
function say(text) {
  ui.note.hidden = false;
  ui.note.textContent = text;
}

function clearStage() {
  clearTimeout(advanceTimer);
  setSheet('fit');
  pickHandler = null;
  unpin();
  ui.answers.replaceChildren();
  ui.note.hidden = Boolean(viewer);
}

// ---------------------------------------------------------------- the card on the model
//
// The card follows its region smoothly: the viewer's tracker locks the side
// and the leader's end point, the follower keeps the card's spot until it no
// longer fits and damps every move, and all layout is measured by observers,
// never in the frame loop.

/** Stage-local boxes the card must keep clear of, and the sizes it is placed with. */
const layout = { width: 0, height: 0, avoid: /** @type {Rect[]} */ ([]), w: 0, h: 0 };
const follower = createFollower();
/** Whether the card is pinned to a region. */
let pinned = false;
/** Follows the pinned region in 3D; in a slice the region does not move. @type {ReturnType<ReturnType<typeof createViewer>['track']> | null} */
let tracker = null;

function measure() {
  const stage = ui.stage.getBoundingClientRect();
  if (stage.width !== layout.width || stage.height !== layout.height) follower.replace();
  layout.width = stage.width;
  layout.height = stage.height;
  layout.avoid = [ui.answers, ui.zoom, ui.legend].map(el => el.getBoundingClientRect())
    .filter(r => r.width && r.height)
    .map(r => ({ left: r.left - stage.left - 6, top: r.top - stage.top - 6, right: r.right - stage.left + 6, bottom: r.bottom - stage.top + 6 }));
  layout.w = ui.callout.offsetWidth;
  layout.h = ui.callout.offsetHeight;
}
const observer = new ResizeObserver(() => { measure(); updateCallout(0); });
for (const el of [ui.stage, ui.answers, ui.zoom, ui.legend, ui.callout]) observer.observe(el);
// They also move without resizing, when the site's notices come and go.
ui.stage.parentElement?.addEventListener('transitionend', e => {
  if (e.propertyName === 'bottom') { measure(); updateCallout(0); }
});

/** Pins the card (already filled in) to a region in the 3D model or in the slice on show. @param {string} id */
function pin(id) {
  ui.callout.hidden = false;
  follower.reset();
  pinned = true;
  tracker = ui.slice.hidden && viewer ? viewer.track([id]) : null;
  measure();
  updateCallout(0);
}

function unpin() {
  pinned = false;
  tracker = null;
  ui.callout.hidden = true;
  ui.leader.classList.remove('on');
}

/** Where the highlighted region shows in the slice: its biggest path, with points along its outline. @returns {Tracked | null} */
function slicePoints() {
  const stage = ui.stage.getBoundingClientRect();
  const paths = /** @type {SVGPathElement[]} */ ([...ui.slice.querySelectorAll('.part.target')]);
  const area = (/** @type {SVGPathElement} */ p) => { const r = p.getBoundingClientRect(); return r.width * r.height; };
  const path = paths.sort((a, b) => area(b) - area(a))[0];
  const matrix = path?.getScreenCTM();
  if (!path || !matrix) return null;
  const box = path.getBoundingClientRect();
  const length = path.getTotalLength();
  const points = Array.from({ length: 48 }, (_, i) => {
    const p = path.getPointAtLength(length * i / 48).matrixTransform(matrix);
    return /** @type {[number, number]} */ ([p.x - stage.left, p.y - stage.top]);
  });
  /** @type {[number, number]} */
  const centre = [box.left + box.width / 2 - stage.left, box.top + box.height / 2 - stage.top];
  const target = points.reduce((best, p) => (Math.hypot(p[0] - centre[0], p[1] - centre[1]) < Math.hypot(best[0] - centre[0], best[1] - centre[1]) ? p : best));
  return { centre, points, target };
}

/** Moves the card and its leader for this frame. @param {number} seconds since the last frame */
function updateCallout(seconds) {
  if (!pinned) return;
  // A static slice only needs updates on layout changes, not every frame.
  if (!tracker && seconds > 0) return;
  if (docked.matches) {
    ui.leader.classList.remove('on');
    return;
  }
  const where = tracker ? tracker.update(seconds) : ui.slice.hidden ? null : slicePoints();
  if (!where) {
    ui.callout.style.visibility = 'hidden';
    ui.leader.classList.remove('on');
    return;
  }
  ui.callout.style.visibility = '';
  const xs = where.points.map(p => p[0]);
  const ys = where.points.map(p => p[1]);
  const around = { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  const { w, h } = layout;
  const { x, y } = follower.step({
    anchor: where.centre, around, w, h, seconds, avoid: layout.avoid,
    bounds: { left: 8, top: 8, right: layout.width - 8, bottom: layout.height - 8 },
  });
  ui.callout.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  // The leader runs from the nearest point of the card to a fixed point on the region.
  const [tx, ty] = where.target;
  const ex = Math.max(x, Math.min(x + w, tx));
  const ey = Math.max(y, Math.min(y + h, ty));
  const line = /** @type {SVGLineElement} */ (ui.leader.querySelector('line'));
  const dot = /** @type {SVGCircleElement} */ (ui.leader.querySelector('circle'));
  line.setAttribute('x1', String(ex));
  line.setAttribute('y1', String(ey));
  line.setAttribute('x2', String(tx));
  line.setAttribute('y2', String(ty));
  dot.setAttribute('cx', String(tx));
  dot.setAttribute('cy', String(ty));
  ui.leader.classList.toggle('on', Math.hypot(ex - tx, ey - ty) > 14);
}

// ---------------------------------------------------------------- stage

/**
 * Shows the 3D model (or, without WebGL, the region's best slice).
 * @param {import('./viewer.mjs').Scene3D & { region: string }} spec
 */
async function show3d(spec) {
  if (!viewer) {
    const region = /** @type {Region} */ (regions.get(spec.region));
    const axis = Object.keys(region.slices)[0];
    await showSlice({ axis, index: region.slices[axis][0] }, { highlight: spec.highlight });
    return;
  }
  ui.slice.hidden = true;
  ui.three.hidden = false;
  ui.zoom.hidden = false;
  ui.zoom.classList.remove('flat');
  viewer.show(spec);
}

/**
 * @param {{ axis: string, index: number }} where
 * @param {{ highlight?: string[], pickable?: boolean, onPick?: (id: string) => void }} options
 */
async function showSlice(where, options) {
  const entry = sliceIndex.axes[where.axis].slices[where.index];
  const text = await atlasPack.text(entry.file);
  if (viewer) ui.three.hidden = true;
  ui.slice.hidden = false;
  ui.zoom.hidden = false;
  ui.zoom.classList.add('flat');
  renderSlice(ui.slice, text, sliceIndex, where.axis, where.index, {
    known: new Set(regions.keys()), expand, family: id => family(regions.get(id)?.category ?? ''), ...options,
  });
  sliceZoom.reset();
}

/** Marks slice paths of the given leaf regions. @param {string[]} leaves @param {'correct' | 'wrong'} outcome */
function markSlice(leaves, outcome) {
  for (const path of ui.slice.querySelectorAll('.part')) {
    if (leaves.includes(path.getAttribute('data-region') ?? '')) path.classList.add(outcome);
  }
}

// ---------------------------------------------------------------- introductions

/** Introduces a batch of related regions, one card each, then goes on. @param {string[]} batch */
function introduce(batch, i = 0) {
  if (i >= batch.length) return next();
  clearStage();
  const id = batch[i];
  const region = /** @type {Region} */ (regions.get(id));
  learn({ data: { region: id, phase: 'intro' } });
  ui.calloutName.textContent = region.label;
  ui.calloutCore.textContent = coreOf(id) ? sentence(coreOf(id)) : '';
  ui.calloutWhere.textContent = locationLine(atlas, id, progress().introduced, anchors);
  ui.extras.replaceChildren(...extrasFor(id));
  setLegend([{ swatch: COLORS.target, text: region.label }, ...anchorLegend(true)]);
  // Got it sits where the answer options go, not on the card.
  const gotIt = document.createElement('button');
  gotIt.type = 'button';
  gotIt.className = 'primary';
  gotIt.textContent = 'Got it';
  gotIt.addEventListener('click', () => introduce(batch, i + 1));
  ui.answers.append(gotIt);
  void show3d({ region: id, highlight: [id], anchors: true, view: region.views[0], spin: true }).then(() => pin(id));
}

/** The word origin and a few studies, as small cards that open their source. @param {string} id */
function extrasFor(id) {
  const cards = [];
  const gloss = lesson.glosses[id];
  if (gloss) {
    cards.push(extra('Word origin', `From ${gloss.language} “${gloss.term}”: ${gloss.meaning}.`, () => {
      const p = document.createElement('p');
      p.textContent = `${gloss.language} “${gloss.term}”: ${gloss.meaning}.`;
      return [p, sourceLine('', gloss.source, '')];
    }));
  }
  const facts = [...(lesson.facts[id] ?? [])].sort(() => Math.random() - 0.5).slice(0, FACTS_SHOWN);
  for (const fact of facts) cards.push(extra('Study', fact.statement, () => factDetails(fact)));
  return cards;
}

/** @param {string} kind @param {string} text @param {() => Node[]} details */
function extra(kind, text, details) {
  const card = document.createElement('div');
  card.className = 'extra';
  const p = document.createElement('p');
  const tag = document.createElement('span');
  tag.className = 'kind';
  tag.textContent = kind;
  const body = document.createElement('span');
  body.className = 'text';
  body.textContent = text;
  p.append(tag, body);
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-label', 'Source');
  button.title = 'Source';
  button.append(infoIcon());
  button.addEventListener('click', () => {
    ui.sourceBody.replaceChildren(...details());
    ui.source.showModal();
  });
  card.append(p, button);
  return card;
}

function infoIcon() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'aria-hidden': 'true' })) {
    svg.setAttribute(k, v);
  }
  for (const d of ['M12 16v-4', 'M12 8h.01']) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  const circle = document.createElementNS(NS, 'circle');
  for (const [k, v] of Object.entries({ cx: '12', cy: '12', r: '10' })) circle.setAttribute(k, v);
  svg.prepend(circle);
  return svg;
}

/** @param {Fact} fact */
function factDetails(fact) {
  const statement = document.createElement('p');
  statement.textContent = fact.statement;
  const quote = document.createElement('blockquote');
  quote.textContent = `“${fact.quote}”`;
  const who = fact.attribution.length ? `${fact.attribution[0]}${fact.attribution.length > 1 ? ' et al.' : ''}${fact.year ? `, ${fact.year}` : ''}: ` : '';
  return [statement, quote, sourceLine(who, fact.source, fact.locator ? ` (${fact.locator})` : '')];
}

/** @param {string} before @param {{ name: string, url: string }} source @param {string} after */
function sourceLine(before, source, after) {
  const p = document.createElement('p');
  p.className = 'source';
  const link = document.createElement('a');
  link.href = source.url;
  link.target = '_blank';
  link.rel = 'noopener';
  link.textContent = source.name;
  p.append(before, link, after);
  return p;
}

// ---------------------------------------------------------------- questions

/** @param {string} id @param {1 | 2 | 3 | 4 | 5} [forced] */
function ask(id, forced) {
  clearStage();
  recent = [id, ...recent.filter(other => other !== id)].slice(0, 2);
  const state0 = progress();
  const level = forced ?? ladderLevel(state0, id);
  const question = makeQuestion(atlas, id, level, { known: state0.introduced, confusions: state.get('confusions') ?? {}, webgl: Boolean(viewer) });
  const region = /** @type {Region} */ (regions.get(id));
  const inSlice = question.stage === 'slice' && question.slice;
  let graded = false;
  let solved = false;

  /** Grades the first pick only; later picks just find the way to the answer. @param {boolean} right @param {string} [wrongId] */
  const grade = (right, wrongId) => {
    if (graded) return;
    graded = true;
    learn({ score: right ? 1 : -1, data: { region: id, phase: 'review' } });
    if (!right && wrongId) state.set('confusions', addConfusion(state.get('confusions') ?? {}, id, wrongId));
  };
  /** Source buttons under the options, locked until the answer is found. @type {HTMLButtonElement[]} */
  const sources = [];
  const solve = () => {
    solved = true;
    grade(true);
    pickHandler = null;
    for (const source of sources) source.disabled = false;
    advanceTimer = setTimeout(next, sources.length ? FACT_ADVANCE_DELAY : ADVANCE_DELAY);
  };

  if (question.mode === 'choose') {
    const line = document.createElement('p');
    line.className = 'ask-line';
    line.append(Object.assign(document.createElement('span'), { className: 'ask', textContent: 'Which structure is highlighted?' }));
    ui.answers.append(line);
    for (const option of question.options) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.id = option;
      button.textContent = label(option);
      button.addEventListener('click', () => {
        if (solved) return;
        if (option === id) {
          button.classList.add('correct');
          if (inSlice) markSlice(expand(id), 'correct');
          else viewer?.mark(id, 'correct');
          solve();
        } else {
          button.classList.add('wrong');
          button.disabled = true;
          grade(false, option);
        }
      });
      const choice = document.createElement('div');
      choice.className = 'choice';
      choice.append(button);
      const facts = lesson.facts[option] ?? [];
      const fact = facts[Math.floor(Math.random() * facts.length)];
      if (fact) {
        // Only the statement: the source names the region and often gives the answer away.
        const p = document.createElement('p');
        p.className = 'fact';
        const text = document.createElement('span');
        text.textContent = fact.statement;
        const source = document.createElement('button');
        source.type = 'button';
        source.disabled = true;
        source.setAttribute('aria-label', 'Source');
        source.title = 'Source, after the answer';
        source.append(infoIcon());
        source.addEventListener('click', () => {
          // Reading the source holds the next exercise until the dialog closes.
          clearTimeout(advanceTimer);
          ui.source.addEventListener('close', next, { once: true });
          ui.sourceBody.replaceChildren(...factDetails(fact));
          ui.source.showModal();
        });
        sources.push(source);
        p.append(text, source);
        choice.append(p);
      }
      ui.answers.append(choice);
    }
    setLegend([{ swatch: COLORS.target, text: '?' }, ...anchorLegend(question.anchors && !inSlice)]);
    if (inSlice) void showSlice(/** @type {{ axis: string, index: number }} */ (question.slice), { highlight: [id] });
    else void show3d({ region: id, highlight: [id], anchors: question.anchors, view: region.views[question.view] });
    return;
  }

  // Half the time a region with a role is asked for by that role, the pairing the introduction shows.
  const wanted = coreOf(id) && Math.random() < 0.5 ? `the region that ${coreOf(id)}` : nameOf(region.label);
  // With no options to read, the only words on the stage say what to find.
  const ask = document.createElement('p');
  ask.className = 'ask';
  ask.textContent = `Find ${wanted}`;
  ui.answers.append(ask);
  setLegend([]);
  if (inSlice) {
    /** @type {Set<string>} */
    const tried = new Set();
    void showSlice(/** @type {{ axis: string, index: number }} */ (question.slice), {
      pickable: true,
      onPick: picked => {
        if (solved || tried.has(picked)) return;
        if (picked === id || expand(id).includes(picked)) {
          markSlice(expand(id), 'correct');
          solve();
        } else {
          tried.add(picked);
          markSlice([picked], 'wrong');
          grade(false, parentIn(picked, question.options) ?? picked);
        }
      },
    });
  } else {
    void show3d({ region: id, candidates: question.options, anchors: false, view: region.views[0] });
    pickHandler = picked => {
      const owner = ownerIn(picked, question.options);
      if (owner === id) {
        viewer?.mark(id, 'correct');
        solve();
      } else {
        viewer?.mark(owner, 'wrong');
        grade(false, owner);
      }
    };
  }
}

/** The option a clicked leaf mesh belongs to (composites own their members). @param {string} leaf @param {string[]} options */
function ownerIn(leaf, options) {
  return options.find(option => option === leaf || expand(option).includes(leaf)) ?? leaf;
}

/** @param {string} leaf @param {string[]} options */
function parentIn(leaf, options) {
  return options.find(option => option !== leaf && expand(option).includes(leaf));
}

// ---------------------------------------------------------------- flow

/** The next exercise; the flow has no end. */
function next() {
  const step = pickStep(progress(), lesson.groups, { hasFacts, available, recent });
  if (!step) {
    clearStage();
    say('Nothing to practise in this browser.');
    return;
  }
  if (step.kind === 'intro') introduce(step.regions);
  else ask(step.region);
}

async function start() {
  const lessonPack = await slot('lesson').load();
  lesson = await lessonPack.json('lesson.json');
  atlasPack = await slot('atlas').load();
  const [data, slicesData] = await Promise.all([atlasPack.json('regions.json'), atlasPack.json('slices/index.json')]);
  sliceIndex = slicesData;
  anchors = data.anchors;
  regions = new Map(data.regions.map((/** @type {Region} */ r) => [r.id, r]));
  atlas = indexAtlas(data.regions, lesson.groups, lesson.glosses);
  for (const group of lesson.groups) for (const region of group.regions) declared.add(region);
  if (hasWebGL()) {
    try {
      const mesh = decodeMesh(await atlasPack.bytes(data.mesh.file));
      viewer = createViewer(ui.three, data, mesh, { onPick: id => pickHandler?.(id), onFrame: updateCallout, onInteract: markUsed, reducedMotion });
    } catch (error) {
      console.warn('3D view unavailable', error);
      viewer = null;
    }
  }
  if (!viewer) {
    ui.three.hidden = true;
    ui.note.hidden = false;
    ui.note.textContent = 'This browser cannot show the 3D model, so all questions use slices.';
  }
  await historyReady();
  const debug = /^#try=([a-z0-9-]+):([1-5])$/.exec(location.hash);
  if (debug && regions.has(debug[1])) ask(debug[1], /** @type {1 | 2 | 3 | 4 | 5} */ (Number(debug[2])));
  else next();
}

node('source-close').addEventListener('click', () => ui.source.close());
// A click on the backdrop lands on the dialog itself, outside its content.
ui.source.addEventListener('click', event => { if (event.target === ui.source) ui.source.close(); });

// ---------------------------------------------------------------- moving the view

/** The movement hint stays until the model or a slice is first moved. */
function markUsed() {
  ui.zoom.classList.add('used');
}
// Zoom and pan of the slice shown; the card follows a region in it.
const sliceZoom = createSliceZoom(ui.slice, { onChange: () => updateCallout(0), onStart: markUsed });
/** Zoom in by `factor`, or out below 1, on whichever is shown. @param {number} factor */
function zoomBy(factor) {
  markUsed();
  if (!ui.slice.hidden) sliceZoom.zoom(factor);
  else viewer?.zoom(factor);
  follower.replace();
}
ui.zoomIn.addEventListener('click', () => zoomBy(1.25));
ui.zoomOut.addEventListener('click', () => zoomBy(0.8));
ui.zoomReset.addEventListener('click', () => {
  if (!ui.slice.hidden) sliceZoom.reset();
  else viewer?.reset();
  follower.replace();
});

// ---------------------------------------------------------------- the sheet (phones)
//
// The handle sets how much of the sheet shows: one line (peek), its content
// up to a cap (fit), or nearly the whole screen (full). A tap switches
// between peek and fit; a drag goes one size up or down.

/** @param {'peek' | 'fit' | 'full'} size */
function setSheet(size) {
  if (size === 'fit') delete ui.sheet.dataset.size;
  else ui.sheet.dataset.size = size;
  if (size !== 'peek') ui.sheet.scrollTop = 0;
  const open = size !== 'peek';
  ui.sheetHandle.setAttribute('aria-expanded', String(open));
  ui.sheetHandle.setAttribute('aria-label', open ? 'Show less' : 'Show more');
}
const sheetSize = () => /** @type {'peek' | 'fit' | 'full'} */ (ui.sheet.dataset.size ?? 'fit');
/** @type {number | null} */
let handleFrom = null;
ui.sheetHandle.addEventListener('pointerdown', event => { handleFrom = event.clientY; });
ui.sheetHandle.addEventListener('pointerup', event => {
  if (handleFrom === null) return;
  const dy = event.clientY - handleFrom;
  handleFrom = null;
  if (Math.abs(dy) < 24) return;
  // A drag: the click that follows is not a tap.
  ui.sheetHandle.dataset.dragged = '';
  const sizes = /** @type {const} */ (['peek', 'fit', 'full']);
  const i = sizes.indexOf(sheetSize()) + (dy < 0 ? 1 : -1);
  setSheet(sizes[Math.max(0, Math.min(2, i))]);
});
ui.sheetHandle.addEventListener('pointercancel', () => { handleFrom = null; });
ui.sheetHandle.addEventListener('click', () => {
  if ('dragged' in ui.sheetHandle.dataset) { delete ui.sheetHandle.dataset.dragged; return; }
  setSheet(sheetSize() === 'peek' ? 'fit' : 'peek');
});
start().catch(error => {
  console.warn(error);
  say(error?.code === 'needs-file' ? error.message : 'Could not load the brain atlas.');
});
