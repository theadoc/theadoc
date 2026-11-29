import { attempt, context, engage, history, historyReady, slot, state, target } from 'vizint';
import { decodeMesh } from './atlas.mjs';
import { addConfusion, contrastLine, family, hintsFor, indexAtlas, locationLine, makeQuestion, nameOf, scoreFor } from './questions.mjs';
import {
  attemptActivity, factKey, introActivity, ladderLevel, nextStep, PASS, planSession, recordAnswer, recordIntro, replay,
  retrievability, SESSION_LENGTH,
} from './scheduler.mjs';
import { renderSlice } from './slices.mjs';
import { COLORS, createViewer, hasWebGL } from './viewer.mjs';

/**
 * @typedef {import('./questions.mjs').Region & { mesh?: import('./atlas.mjs').PartRange[] }} Region
 * @typedef {import('./questions.mjs').Question} Question
 * @typedef {{ id: string, statement: string, tier: string, reviewed: boolean, attribution: string[], quote: string,
 *   locator: string, source: { name: string, url: string }, year?: number }} Fact
 * @typedef {{ title: string, topic: string, groups: { id: string, title: string, regions: string[] }[],
 *   glosses: Record<string, { term: string, language: string, meaning: string, source: { name: string, url: string }, reviewed: boolean }>,
 *   facts: Record<string, Fact[]> }} Lesson
 */

const node = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const ui = {
  three: node('three'), slice: node('slice'), note: node('stage-note'), legend: node('legend'),
  session: node('session'), level: node('level'), card: node('card'), cardTitle: node('card-title'), cardGloss: node('card-gloss'),
  cardWhere: node('card-where'), cardFacts: node('card-facts'), prompt: node('prompt'), answers: node('answers'),
  hint: /** @type {HTMLButtonElement} */ (node('hint')), hintList: node('hint-list'), feedback: node('feedback'),
  gotIt: node('got-it'), next: node('continue'), skip: node('skip'), again: node('again'), summary: node('brain-summary'),
  modeLearn: node('mode-learn'), modeBrain: node('mode-brain'), zoomIn: node('zoom-in'), zoomOut: node('zoom-out'),
};
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const LEVEL_NAMES = { 1: 'Warm-up', 2: 'Same family', 3: 'Close neighbours', 4: 'Find it', 5: 'Slices' };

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
/** @type {import('vizint').Pack} */
let atlasPack;
/** @type {ReturnType<typeof createViewer> | null} */
let viewer = null;
/** @type {Map<string, string>} */
const factIds = new Map();
/** Regions whose facts the build declared. */
const declared = new Set();
/** @type {ReturnType<typeof planSession>} */
let session;
let correctCount = 0;
/** @type {(() => void) | null} */
let redraw = null;

const progress = () => replay(/** @type {any} */ (history()), factIds);
const expand = (/** @type {string} */ id) => regions.get(id)?.members ?? [id];
const label = (/** @type {string} */ id) => regions.get(id)?.label ?? id;
const known = () => new Set(progress().introduced);
const hasFacts = (/** @type {string} */ id) => Boolean(lesson.facts[id]?.length);
const available = (/** @type {string} */ id) => {
  if (!declared.has(id)) return false;
  return Boolean(viewer) || Object.keys(regions.get(id)?.slices ?? {}).length > 0;
};

function clearPanel() {
  ui.card.hidden = true;
  ui.prompt.textContent = '';
  ui.answers.replaceChildren();
  ui.hint.hidden = true;
  ui.hintList.replaceChildren();
  ui.feedback.replaceChildren();
  ui.summary.hidden = true;
  for (const button of [ui.gotIt, ui.next, ui.skip, ui.again]) button.hidden = true;
  ui.level.textContent = '';
}

/** @param {{ swatch: string, text: string }[]} items */
function setLegend(items) {
  ui.legend.replaceChildren(...items.map(({ swatch, text }) => {
    const span = document.createElement('span');
    span.style.setProperty('--swatch', swatch);
    span.textContent = text;
    return span;
  }));
}

/**
 * Shows the 3D model (or, without WebGL, the region's best slice).
 * @param {import('./viewer.mjs').Scene3D & { region: string }} spec
 */
function show3d(spec) {
  if (!viewer) {
    const region = /** @type {Region} */ (regions.get(spec.region));
    const axis = Object.keys(region.slices)[0];
    void showSlice({ axis, index: region.slices[axis][0] }, { highlight: spec.highlight, contrast: spec.contrast });
    return;
  }
  ui.slice.hidden = true;
  ui.three.hidden = false;
  viewer.show(spec);
}

/**
 * @param {{ axis: string, index: number }} where
 * @param {{ highlight?: string[], contrast?: string[], pickable?: boolean, onPick?: (id: string) => void }} options
 */
async function showSlice(where, options) {
  const entry = sliceIndex.axes[where.axis].slices[where.index];
  const text = await atlasPack.text(entry.file);
  if (viewer) ui.three.hidden = true;
  ui.slice.hidden = false;
  renderSlice(ui.slice, text, sliceIndex, where.axis, where.index, {
    known: new Set(regions.keys()), expand, family: id => family(regions.get(id)?.category ?? ''), ...options,
  });
}

// ---------------------------------------------------------------- intro

/** @param {string} id */
function intro(id) {
  clearPanel();
  const region = /** @type {Region} */ (regions.get(id));
  engage({ activity: introActivity(id), targets: [target('fact', factKey(id))] });
  ui.card.hidden = false;
  ui.cardTitle.textContent = region.label;
  const gloss = lesson.glosses[id];
  ui.cardGloss.textContent = gloss ? `From ${gloss.language} “${gloss.term}”: ${gloss.meaning}.` : '';
  ui.cardGloss.hidden = !gloss;
  ui.cardWhere.textContent = locationLine(atlas, id, known(), anchors);
  ui.cardFacts.replaceChildren(...(lesson.facts[id] ?? []).slice(0, 2).map(factBlock));
  ui.prompt.textContent = 'Have a look, then check yourself.';
  ui.gotIt.hidden = false;
  ui.session.textContent = sessionText();
  setLegend([{ swatch: COLORS.target, text: region.label }, ...anchorLegend(true)]);
  redraw = () => show3d({ region: id, highlight: [id], anchors: true, view: region.views[0], spin: true });
  redraw();
  ui.gotIt.onclick = () => {
    recordIntro(session, id);
    ask(id, 1);
  };
}

/** @param {Fact} fact */
function factBlock(fact) {
  const box = document.createElement('div');
  box.className = 'fact';
  const statement = document.createElement('p');
  statement.textContent = fact.statement;
  if (!fact.reviewed) {
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = 'draft';
    badge.title = 'Drafted by a language model from the cited abstract and checked automatically, not yet by a person.';
    statement.append(badge);
  }
  const quote = document.createElement('blockquote');
  quote.textContent = `“${fact.quote}”`;
  const source = document.createElement('p');
  source.className = 'source';
  const link = document.createElement('a');
  link.href = fact.source.url;
  link.target = '_blank';
  link.rel = 'noopener';
  link.textContent = fact.source.name;
  const who = fact.attribution.length ? `${fact.attribution[0]}${fact.attribution.length > 1 ? ' et al.' : ''}${fact.year ? `, ${fact.year}` : ''}: ` : '';
  source.append(who, link, ` (${fact.locator})`);
  box.append(statement, quote, source);
  return box;
}

/** @param {boolean} on */
function anchorLegend(on) {
  return on ? [{ swatch: '#4f9fe0', text: 'ventricles' }, { swatch: '#e9e2cf', text: 'corpus callosum' }, { swatch: '#a08f84', text: 'brainstem' }] : [];
}

// ---------------------------------------------------------------- questions

/** @param {string} id @param {1 | 2 | 3 | 4 | 5} [forced] */
function ask(id, forced) {
  clearPanel();
  const state0 = progress();
  const level = forced ?? ladderLevel(state0, id);
  const question = makeQuestion(atlas, id, level, { known: state0.introduced, confusions: state.get('confusions') ?? {}, webgl: Boolean(viewer) });
  const region = /** @type {Region} */ (regions.get(id));
  let hints = 0;
  let answered = false;
  ui.session.textContent = sessionText();
  ui.level.textContent = LEVEL_NAMES[question.level];
  ui.skip.hidden = false;
  const hintTexts = hintsFor(atlas, id);
  ui.hint.disabled = false;
  ui.hint.onclick = () => {
    if (hints >= hintTexts.length) return;
    const li = document.createElement('li');
    li.textContent = hintTexts[hints];
    ui.hintList.append(li);
    hints += 1;
    ui.hint.disabled = hints >= hintTexts.length;
  };

  /** @param {string} chosen */
  const answer = chosen => {
    if (answered) return;
    answered = true;
    const correct = chosen === id || (question.mode === 'find' && expand(id).includes(chosen));
    const score = correct ? scoreFor(hints) : 0;
    attempt({ score, targets: [target('fact', factKey(id))], activity: attemptActivity(question.level) });
    recordAnswer(session, id, score);
    if (score >= PASS) correctCount += 1;
    for (const button of ui.answers.querySelectorAll('button')) {
      const b = /** @type {HTMLButtonElement} */ (button);
      b.disabled = true;
      if (b.dataset.id === id) b.classList.add('correct');
      else if (b.dataset.id === chosen) b.classList.add('wrong');
    }
    ui.hint.hidden = true;
    ui.skip.hidden = true;
    ui.next.hidden = false;
    ui.next.focus();
    ui.session.textContent = sessionText();
    const wrongId = correct ? null : (parentIn(chosen, question.options) ?? chosen);
    if (correct) {
      const gloss = lesson.glosses[id];
      ui.feedback.textContent = `Right: ${nameOf(region.label)}.${hints ? ` (${hints} hint${hints > 1 ? 's' : ''})` : ''}`
        + (gloss ? ` ${gloss.language} “${gloss.term}” means ${gloss.meaning}.` : '');
      redrawWith([]);
    } else {
      state.set('confusions', addConfusion(state.get('confusions') ?? {}, id, /** @type {string} */ (wrongId)));
      const other = regions.get(/** @type {string} */ (wrongId));
      const line = other ? ` ${contrastLine(region, other)}` : '';
      ui.feedback.replaceChildren(swatch(COLORS.target), ` That was ${nameOf(region.label)}. `,
        ...(other ? [swatch(COLORS.contrast), ` You picked ${nameOf(other.label)}.${line}`] : []));
      redrawWith(other ? [other.id] : []);
      setLegend([{ swatch: COLORS.target, text: region.label }, ...(other ? [{ swatch: COLORS.contrast, text: other.label }] : [])]);
    }
  };

  /** Re-shows the scene after an answer, with the mix-up (if any) in a second colour. @param {string[]} contrast */
  const redrawWith = contrast => {
    if (question.stage === 'slice' && question.slice) {
      redraw = () => void showSlice(/** @type {{ axis: string, index: number }} */ (question.slice), { highlight: [id], contrast });
    } else {
      redraw = () => show3d({ region: id, highlight: [id], contrast, anchors: true, view: region.views[question.view] });
    }
    redraw();
  };

  if (question.mode === 'choose') {
    ui.prompt.textContent = question.stage === 'slice' ? 'Which region is highlighted in this slice?' : 'Which region is highlighted?';
    for (const option of question.options) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.id = option;
      button.textContent = label(option);
      button.addEventListener('click', () => answer(option));
      ui.answers.append(button);
    }
    setLegend([{ swatch: COLORS.target, text: '?' }, ...anchorLegend(question.anchors && question.stage === '3d')]);
    if (question.stage === 'slice' && question.slice) {
      const where = question.slice;
      redraw = () => void showSlice(where, { highlight: [id] });
    } else {
      redraw = () => show3d({ region: id, highlight: [id], anchors: question.anchors, view: region.views[question.view] });
    }
  } else {
    ui.prompt.textContent = question.stage === 'slice' ? `Click ${nameOf(region.label)} in this slice.` : `Click ${nameOf(region.label)}.`;
    setLegend([]);
    if (question.stage === 'slice' && question.slice) {
      const where = question.slice;
      redraw = () => void showSlice(where, { pickable: !answered, onPick: picked => answer(picked) });
    } else {
      redraw = () => show3d({ region: id, candidates: question.options, anchors: false, view: region.views[0] });
    }
  }
  ui.hint.hidden = false;
  pickHandler = question.mode === 'find' && question.stage === '3d' ? (/** @type {string} */ picked) => answer(ownerIn(picked, question.options)) : null;
  redraw();
}

/** The option a clicked leaf mesh belongs to (composites own their members). @param {string} leaf @param {string[]} options */
function ownerIn(leaf, options) {
  return options.find(option => option === leaf || expand(option).includes(leaf)) ?? leaf;
}

/** @param {string} leaf @param {string[]} options */
function parentIn(leaf, options) {
  return options.find(option => option !== leaf && expand(option).includes(leaf));
}

/** @param {string} color */
function swatch(color) {
  const span = document.createElement('span');
  span.className = 'swatch';
  span.style.background = color;
  return span;
}

/** @type {((region: string) => void) | null} */
let pickHandler = null;

function sessionText() {
  return `Question ${Math.min(session.asked + 1, SESSION_LENGTH)} of ${SESSION_LENGTH} · ${correctCount} right`;
}

// ---------------------------------------------------------------- session

function next() {
  pickHandler = null;
  const step = nextStep(session, progress());
  if (!step) return finish();
  if (step.kind === 'intro') intro(step.region);
  else ask(step.region);
}

function finish() {
  clearPanel();
  const p = progress();
  ui.prompt.textContent = session.asked
    ? `Session done: ${correctCount} of ${session.asked} right.`
    : 'Nothing to practise right now.';
  const due = [...p.introduced].filter(id => (p.cards.get(id)?.due.getTime() ?? 0) <= Date.now()).length;
  ui.feedback.textContent = `${p.introduced.size} of ${atlas.order.length} regions met so far${due ? `, ${due} due for review` : ''}. Another round brings in new ones.`;
  ui.again.hidden = false;
  ui.session.textContent = '';
  showBrain(false);
}

function startSession() {
  session = planSession(progress(), lesson.groups, { hasFacts, available });
  correctCount = 0;
  next();
}

// ---------------------------------------------------------------- my brain

/** @param {boolean} withSummary */
function showBrain(withSummary) {
  const p = progress();
  const now = new Date();
  /** @type {Map<string, number>} */
  const colours = new Map();
  for (const id of p.introduced) for (const leaf of expand(id)) colours.set(leaf, Math.max(colours.get(leaf) ?? 0, retrievability(p, id, now)));
  setLegend([{ swatch: '#7fe0a0', text: 'remembered well' }, { swatch: '#3a7a55', text: 'fading' }]);
  if (viewer) {
    ui.slice.hidden = true;
    ui.three.hidden = false;
    viewer.show({ progress: colours, anchors: false, view: { dir: [-0.75, 0.45, 0.48], up: [0, 0, 1], hemi: 'both', fade: [] }, spin: true });
  }
  if (!withSummary) return;
  ui.summary.hidden = false;
  const strong = [...p.introduced].filter(id => retrievability(p, id, now) >= 0.9).length;
  const groups = lesson.groups.map(group => {
    const met = group.regions.filter(id => p.introduced.has(id)).length;
    return `${group.title}: ${met} of ${group.regions.length}`;
  });
  const intro = document.createElement('p');
  intro.textContent = `You have met ${p.introduced.size} of ${atlas.order.length} regions; ${strong} are well remembered. Learned regions are green in the model.`;
  const list = document.createElement('ul');
  list.append(...groups.map(text => Object.assign(document.createElement('li'), { textContent: text })));
  ui.summary.replaceChildren(intro, list);
}

/** @param {'learn' | 'brain'} mode */
function setMode(mode) {
  ui.modeLearn.setAttribute('aria-selected', String(mode === 'learn'));
  ui.modeBrain.setAttribute('aria-selected', String(mode === 'brain'));
  const learning = mode === 'learn';
  for (const el of [ui.card, ui.prompt, ui.answers, node('hints'), ui.feedback, node('actions'), node('session'), ui.level]) {
    el.style.display = learning ? '' : 'none';
  }
  if (learning) {
    ui.summary.hidden = true;
    if (redraw && !session.done) redraw();
    else if (session.done) finish();
  } else {
    showBrain(true);
  }
}

// ---------------------------------------------------------------- start

async function start() {
  const lessonPack = await slot('lesson').load();
  lesson = await lessonPack.json('lesson.json');
  atlasPack = await slot('atlas').load();
  const [data, slicesData] = await Promise.all([atlasPack.json('regions.json'), atlasPack.json('slices/index.json')]);
  sliceIndex = slicesData;
  anchors = data.anchors;
  regions = new Map(data.regions.map((/** @type {Region} */ r) => [r.id, r]));
  atlas = indexAtlas(data.regions, lesson.groups, lesson.glosses);
  for (const record of context.targets) {
    const prefix = `key:${context.app}:brain-atlas/`;
    if (record.kind === 'fact' && record.id.startsWith(prefix)) {
      factIds.set(record.id, record.id.slice(prefix.length));
      declared.add(record.id.slice(prefix.length));
    }
  }
  if (hasWebGL()) {
    try {
      const mesh = decodeMesh(await atlasPack.bytes(data.mesh.file));
      viewer = createViewer(ui.three, data, mesh, { onPick: id => pickHandler?.(id), reducedMotion });
    } catch (error) {
      console.warn('3D view unavailable', error);
      viewer = null;
    }
  }
  if (!viewer) {
    ui.three.hidden = true;
    node('mode-brain').hidden = true;
    node('zoom-in').parentElement?.setAttribute('hidden', '');
    ui.note.hidden = false;
    ui.note.textContent = 'This browser cannot show the 3D model, so all questions use slices.';
  }
  await historyReady();
  const debug = /^#try=([a-z0-9-]+):([1-5])$/.exec(location.hash);
  session = planSession(progress(), lesson.groups, { hasFacts, available });
  if (debug && regions.has(debug[1])) ask(debug[1], /** @type {1 | 2 | 3 | 4 | 5} */ (Number(debug[2])));
  else next();
}

ui.next.addEventListener('click', () => next());
ui.skip.addEventListener('click', () => next());
ui.again.addEventListener('click', () => startSession());
ui.modeLearn.addEventListener('click', () => setMode('learn'));
ui.modeBrain.addEventListener('click', () => setMode('brain'));
ui.zoomIn.addEventListener('click', () => viewer?.zoom(0.8));
ui.zoomOut.addEventListener('click', () => viewer?.zoom(1.25));
start().catch(error => {
  console.warn(error);
  ui.prompt.textContent = error?.code === 'needs-file' ? error.message : 'Could not load the brain atlas.';
});
