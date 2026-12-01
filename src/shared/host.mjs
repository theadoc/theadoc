import { rankTags, tagSamples, tagKey } from './tags.mjs';
import { viewFragment } from './view-url.mjs';
// The site's host for every view. A view does all of its own learning logic and
// works without any host; this one listens, stores what the view reports,
// returns the learner's history, and keeps the view's preferences.
import { entries } from './catalog.mjs';
import { readProgress, readTags, saveProgress, saveTags, session } from './storage.mjs';

const mount = document.querySelector('#activity');
const entry = entries.find(({ slug }) => slug === mount.dataset.entry);
const frame = document.querySelector('#activity-template').content.firstElementChild.cloneNode();
const retry = document.querySelector('#retry');
const status = document.querySelector('#save-status');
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
  const matches = exercise => exercise.dataset
    && (activeSlots.get(exercise.dataset.slot) ?? entry.defaultSlots[exercise.dataset.slot]) === exercise.dataset.id;
  if (linked && (!linked.dataset || matches(linked))) return linked;
  return entry.exercises.find(matches) ?? (entry.exercises.length === 1 ? entry.exercises[0] : undefined);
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

async function persist() {
  if (saving) return;
  saving = true;
  retry.hidden = true;
  status.textContent = '';
  try {
    while (pending.length) {
      await saveProgress(pending[0]);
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
  let entries = [];
  try {
    entries = (await readProgress(entry.slug)).map(({ id, at, data }) => ({ id, at, data }));
  } catch {
    status.textContent = 'Could not load your earlier progress.';
  }
  send({ type: 'history', entries, state: readState() });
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
  if (data.type === 'progress' && typeof data.id === 'string'
    && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(data.id) && data.data && typeof data.data === 'object' && !Array.isArray(data.data)) {
    try {
      const json = JSON.stringify(data.data);
      if (json.length <= 16_384 && json.startsWith('{')) {
        pending.push({ view: entry.slug, id: data.id, at: Date.now(), data: JSON.parse(json) });
        void persist();
      }
    } catch {
      // Only JSON progress payloads are supported.
    }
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
