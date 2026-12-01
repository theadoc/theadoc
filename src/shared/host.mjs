import { rankTags, tagSamples, tagKey } from './tags.mjs';
import { viewFragment } from './view-url.mjs';
// The site's host for every view. A view does all of its own learning logic and
// works without any host; this one listens, stores what the view reports,
// returns the learner's history, and keeps the view's preferences.
import { app, entries } from './catalog.mjs';
import { readRecords, readTags, saveObservation, saveTags, session } from './storage.mjs';

const mount = document.querySelector('#activity');
const entry = entries.find(({ slug }) => slug === mount.dataset.entry);
const frame = document.querySelector('#activity-template').content.firstElementChild.cloneNode();
const retry = document.querySelector('#retry');
const status = document.querySelector('#save-status');
const allowed = new Map(entry.targets.map(record => [`${record.kind}:${record.id}`, record]));
const inScope = activity => activity === entry.activity || activity.startsWith(entry.activity + '/');
const profile = JSON.stringify(session ? [session.origin, session.account.id] : ['guest']);
const stateKey = `vizint-view-state/${profile}/${entry.slug}`;
const pending = [];
let intake = Promise.resolve();
let saving = false;

function readState() {
  try {
    return JSON.parse(localStorage.getItem(stateKey) ?? '{}');
  } catch {
    return {};
  }
}

const send = message => frame.contentWindow.postMessage(message, '*');

function viewUrl() {
  return 'view.html' + viewFragment(entry.exercises, location.hash, readState());
}

let activeSlots = new URLSearchParams(viewFragment(entry.exercises, location.hash, readState()).slice(1));

function selectedExercise() {
  const linked = entry.exercises.find(exercise => location.hash === '#' + exercise.anchor);
  const dataset = entry.exercises.find(exercise => exercise.dataset
    && (activeSlots.get(exercise.dataset.slot) ?? entry.defaultSlots[exercise.dataset.slot]) === exercise.dataset.id);
  return dataset ?? (linked?.dataset ? undefined : linked) ?? (entry.exercises.length === 1 ? entry.exercises[0] : undefined);
}

const shell = document.querySelector('#activity-shell');
const toggle = document.querySelector('#fullscreen-toggle');
const fullscreenStatus = document.querySelector('#fullscreen-status');
const isFullscreen = () => document.fullscreenElement === shell;
toggle.hidden = !document.fullscreenEnabled || !shell.requestFullscreen;

toggle.addEventListener('click', async () => {
  fullscreenStatus.textContent = '';
  try {
    if (isFullscreen()) await document.exitFullscreen();
    else await shell.requestFullscreen();
  } catch {
    fullscreenStatus.textContent = 'Could not change fullscreen mode.';
  }
});

let wasFullscreen = false;
document.addEventListener('fullscreenchange', () => {
  const fullscreen = isFullscreen();
  if (fullscreen === wasFullscreen) return;
  wasFullscreen = fullscreen;
  const label = fullscreen ? 'Exit fullscreen' : 'Fullscreen';
  toggle.setAttribute('aria-label', label);
  toggle.title = label;
  toggle.focus({ preventScroll: true });
  if (!fullscreen) requestAnimationFrame(() => send({ type: 'measure-height' }));
});

// Bulk targets, such as one fact per word of a language, stay out of the
// catalog. Each set is a hashed file loaded when an event first names it.
const bulk = (entry.bulk ?? []).map(set => ({ ...set, records: undefined }));

async function loadBulk({ path, sha256 }) {
  const response = await fetch(new URL(path, import.meta.url));
  if (!response.ok) throw new Error(`Could not load ${path}`);
  const bytes = await response.arrayBuffer();
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    byte => byte.toString(16).padStart(2, '0')).join('');
  if (digest !== sha256) throw new Error(`${path} does not match its hash`);
  return new Map(JSON.parse(new TextDecoder().decode(bytes)).map(record => [`${record.kind}:${record.id}`, record]));
}

async function record(target) {
  const key = `${target?.kind}:${target?.id}`;
  if (allowed.has(key)) return allowed.get(key);
  const set = typeof target?.id === 'string' && bulk.find(({ prefix }) => target.id.startsWith(prefix));
  if (!set) return undefined;
  set.records ??= loadBulk(set);
  try {
    return (await set.records).get(key);
  } catch {
    set.records = undefined;
    return undefined;
  }
}

// The target records of a valid event, or undefined for an invalid one.
async function accept(event) {
  const shaped = event?.kind === 'learning-event' && typeof event.id === 'string' && event.type === entry.type
    && Number.isFinite(event.occurredAtMs) && event.origin?.app === app && typeof event.origin.activity === 'string'
    && inScope(event.origin.activity) && Array.isArray(event.targets) && event.targets.length > 0
    && (event.type === 'attempt' ? Number.isFinite(event.score) && event.score >= 0 && event.score <= 1 : !('score' in event));
  if (!shaped) return undefined;
  const records = await Promise.all(event.targets.map(record));
  return records.every(Boolean) ? records : undefined;
}

async function persist() {
  if (saving) return;
  saving = true;
  retry.hidden = true;
  status.textContent = '';
  try {
    while (pending.length) {
      const { event, records } = pending[0];
      await saveObservation(event, records);
      pending.shift();
    }
  } catch {
    retry.hidden = false;
    status.textContent = 'Could not save your progress.';
  } finally {
    saving = false;
  }
}

async function sendHistory() {
  let events = [];
  try {
    events = (await readRecords()).filter(record => record.kind === 'learning-event'
      && record.origin?.app === app && typeof record.origin.activity === 'string' && inScope(record.origin.activity));
  } catch {
    status.textContent = 'Could not load your earlier progress.';
  }
  send({ type: 'history', events, state: readState() });
}

window.addEventListener('message', ({ source, origin, data }) => {
  // allow-scripts without allow-same-origin gives the view an opaque origin.
  if (source !== frame.contentWindow || origin !== 'null' || !data) return;
  if (data.type === 'hello') void sendHistory();
  if (data.type === 'remember-tags') {
    const now = Date.now();
    const samples = tagSamples(entry.slug, data.tags, data.signal, data.weight, now);
    if (samples.length) {
      const exercise = selectedExercise();
      if (exercise) {
        const explicit = new Set(samples.map(tagKey));
        const declared = tagSamples(entry.slug, exercise.tags, data.signal, data.weight / 2, now);
        samples.push(...declared.filter(sample => !explicit.has(tagKey(sample))));
      }
      intake = intake.then(() => saveTags(samples, now)).catch(() => {
        status.textContent = 'Could not save your recent tags.';
      });
    }
  }
  if (data.type === 'recent-tags' && Number.isSafeInteger(data.request)) {
    const { request, signal, limit } = data;
    void intake.then(readTags).then(
      samples => send({ type: 'tag-results', request, results: rankTags(samples, entry.slug, signal, limit) }),
      () => send({ type: 'tag-results', request, results: [] }),
    );
  }
  if (data.type === 'observation') {
    const event = data.event;
    // A chain keeps events in arrival order while bulk targets load.
    intake = intake.then(async () => {
      const records = await accept(event);
      if (!records) return;
      pending.push({ event, records });
      void persist();
    });
  }
  if (data.type === 'state' && typeof data.key === 'string' && data.key.length <= 200) {
    if (data.key.startsWith('slot:') && typeof data.value === 'string') activeSlots.set(data.key.slice(5), data.value);
    try {
      localStorage.setItem(stateKey, JSON.stringify({ ...readState(), [data.key]: data.value }));
    } catch {
      // Preferences are a convenience; the view keeps working without them.
    }
  }
  if (data.type === 'height' && !isFullscreen() && Number.isFinite(data.value)) {
    mount.style.setProperty('--activity-height', `${Math.max(160, Math.min(1600, Math.ceil(data.value)))}px`);
  }
});

addEventListener('hashchange', () => {
  const linked = entry.exercises.find(({ anchor }) => location.hash === '#' + anchor);
  if (linked?.dataset) {
    activeSlots = new URLSearchParams(viewFragment(entry.exercises, location.hash, readState()).slice(1));
    frame.contentWindow.location.replace(new URL(viewUrl(), location.href).href);
  }
});

retry.addEventListener('click', persist);
frame.src = viewUrl();
mount.append(frame);
