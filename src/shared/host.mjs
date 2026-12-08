import { matches, normalizeRef, NAMESPACE, observation } from './signals.mjs';
// The site's host for every view. A view does all of its own learning logic and
// works without any host; this one listens, stores what the view reports,
// returns the learner's history, and keeps the view's preferences.
import { addNote, markOpened, readProgress, readSignals, saveProgress, saveSignals, session } from './storage.mjs';

const mount = document.querySelector('#activity');
const slug = mount.dataset.entry;
const frame = document.querySelector('#activity-template').content.firstElementChild.cloneNode();
const retry = document.querySelector('#retry');
const status = document.querySelector('#save-status');
const profile = JSON.stringify(session ? [session.origin, session.account.id] : ['guest']);
const stateKey = `vizint-view-state/${profile}/${slug}`;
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
  // A link to the page, such as `city-map/#daily` or `world-map/#map=africa-countries`,
  // goes on to the view. A dataset it names wins over the saved one.
  const linked = new URLSearchParams(location.hash.slice(1));
  linked.delete('_vizintSaved');
  const slots = new URLSearchParams();
  for (const [key, value] of Object.entries(readState())) {
    if (key.startsWith('slot:') && typeof value === 'string' && !linked.has(key.slice(5))) slots.set(key.slice(5), value);
  }
  // Saved slots alone still show setup; with a link the learner came for something, so start it.
  if (slots.size && !linked.size) slots.set('_vizintSaved', '1');
  for (const [key, value] of linked) slots.set(key, value);
  return slots.size ? 'view.html#' + slots : 'view.html';
}

function remember(key, value) {
  try {
    localStorage.setItem(stateKey, JSON.stringify({ ...readState(), [key]: value }));
  } catch {
    // Preferences are a convenience; the view keeps working without them.
  }
}

// The menu drawer. A modal <dialog> brings focus trapping, Escape and focus
// return; a click on the backdrop lands on the dialog itself.
const menu = document.querySelector('#view-menu');
const menuOpen = document.querySelector('#menu-open');
menuOpen.addEventListener('click', () => menu.showModal());
menu.addEventListener('click', event => {
  if (event.target === menu) menu.close();
});

// With a mouse, the menu button fades after a while without movement.
let idleTimer;
function wake() {
  delete document.documentElement.dataset.idle;
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { document.documentElement.dataset.idle = ''; }, 3000);
}
addEventListener('pointermove', event => { if (event.pointerType === 'mouse') wake(); });
wake();

// Browser fullscreen covers the whole page, so the menu stays reachable.
const toggle = document.querySelector('#fullscreen-toggle');
document.querySelector('#fullscreen-item').hidden = !document.fullscreenEnabled;
toggle.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else {
      menu.close();
      await document.documentElement.requestFullscreen();
    }
  } catch {
    notify('Could not change fullscreen mode.');
  }
});

// The credit shows on each visit until dismissed; it also lives in the drawer.
const credit = document.querySelector('#credit-note');
if (credit && !readState()['host:credit-dismissed']) {
  credit.hidden = false;
  // Auto-hides after a few seconds, but never while the pointer or focus is on it.
  const hide = () => { credit.hidden = true; };
  let timer = setTimeout(hide, 6000);
  const pause = () => clearTimeout(timer);
  const resume = () => {
    if (credit.matches(':hover, :focus-within')) return;
    clearTimeout(timer);
    timer = setTimeout(hide, 3000);
  };
  credit.addEventListener('pointerenter', pause);
  credit.addEventListener('focusin', pause);
  credit.addEventListener('pointerleave', resume);
  credit.addEventListener('focusout', resume);
  document.querySelector('#credit-dismiss').addEventListener('click', () => {
    clearTimeout(timer);
    credit.hidden = true;
    remember('host:credit-dismissed', true);
    if (document.activeElement === document.body) menuOpen.focus();
  });
}

// Tells the view how much of its bottom edge the notices cover, so it can lift
// what sits there out of their way while they show.
const notices = document.querySelector('.view-notices');
let noticeClearance = 0;
const sendClearance = () => send({ type: 'insets', bottom: noticeClearance });
new ResizeObserver(() => {
  const { height } = notices.getBoundingClientRect();
  noticeClearance = height ? Math.ceil(height + parseFloat(getComputedStyle(notices).bottom)) : 0;
  sendClearance();
}).observe(notices);

const saveToast = document.querySelector('#save-toast');
const saveLine = document.querySelector('#save-line');
const savedText = session ? 'Progress syncs to your account.' : saveLine.textContent;
saveLine.textContent = savedText;
// Problems show as a toast over the view, and in the drawer's save line.
function notify(text) {
  status.textContent = text;
  saveToast.hidden = !text;
  saveLine.textContent = text || savedText;
}

// Notes: the learner writes one from the drawer, or a view offers a draft with
// { type: 'note', text }. Only the learner's save stores it, linked to this view.
const noteDialog = document.querySelector('#note-dialog');
const noteForm = document.querySelector('#note-form');
const noteToast = document.querySelector('#note-toast');
let noteToastTimer;
function openNote(draft = '') {
  if (noteDialog.open) return;
  menu.close();
  if (draft) noteForm.elements.text.value = draft;
  noteDialog.showModal();
}
document.querySelector('#note-open').addEventListener('click', () => openNote());

async function viewPreview() {
  if (!mount.dataset.preview) return undefined;
  try {
    const response = await fetch(mount.dataset.preview);
    if (!response.ok) return undefined;
    return { bytes: new Uint8Array(await response.arrayBuffer()), mediaType: 'image/png' };
  } catch {
    return undefined;
  }
}

noteDialog.addEventListener('close', async () => {
  const text = noteForm.elements.text.value.trim();
  if (noteDialog.returnValue !== 'save' || !text) return;
  try {
    const view = { title: mount.dataset.title, url: new URL(`../${slug}/`, location.href).href, preview: await viewPreview() };
    await addNote({ text, view });
    noteForm.elements.text.value = '';
    noteToast.hidden = false;
    clearTimeout(noteToastTimer);
    noteToastTimer = setTimeout(() => { noteToast.hidden = true; }, 4000);
  } catch {
    // Keep the text so the learner can try again.
    notify('Could not save your note.');
  }
});

async function persist() {
  if (saving) return;
  saving = true;
  retry.hidden = true;
  notify('');
  try {
    while (pending.length) {
      await saveProgress(pending[0]);
      pending.shift();
    }
  } catch {
    retry.hidden = false;
    notify('Could not save your progress.');
  } finally {
    saving = false;
  }
}

async function sendHistory() {
  let entries = [];
  try {
    entries = (await readProgress(slug)).map(({ id, at, data }) => ({ id, at, data }));
  } catch {
    notify('Could not load your earlier progress.');
  }
  send({ type: 'history', entries, state: readState() });
}

window.addEventListener('message', ({ source, origin, data }) => {
  // allow-scripts without allow-same-origin gives the view an opaque origin.
  if (source !== frame.contentWindow || origin !== 'null' || !data) return;
  if (data.type === 'hello') {
    sendClearance();
    void sendHistory();
  }
  // The host stamps the source itself, so a view cannot report as another.
  if (data.type === 'observe') {
    const observed = observation(data.observation);
    if (observed) {
      const at = Date.now();
      intake = intake.then(() => saveSignals(slug, observed, at)).catch(() => {
        notify('Could not save your recent activity.');
      });
    }
  }
  if (data.type === 'signals' && Number.isSafeInteger(data.request)) {
    const { request } = data;
    const ns = [data.ns ?? []].flat().filter(name => typeof name === 'string' && NAMESPACE.test(name)).slice(0, 16);
    const refs = Array.isArray(data.refs) ? data.refs.slice(0, 1000).map(normalizeRef).filter(Boolean) : undefined;
    const filter = { ns: ns.length ? ns : undefined, refs };
    void intake.then(readSignals).then(
      buckets => send({ type: 'signal-results', request, source: slug, buckets: buckets.filter(bucket => matches(bucket.ref, filter)) }),
      () => send({ type: 'signal-results', request, source: slug, buckets: [] }),
    );
  }
  if (data.type === 'progress' && typeof data.id === 'string'
    && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(data.id) && data.data && typeof data.data === 'object' && !Array.isArray(data.data)) {
    try {
      const json = JSON.stringify(data.data);
      if (json.length <= 16_384 && json.startsWith('{')) {
        pending.push({ view: slug, id: data.id, at: Date.now(), data: JSON.parse(json) });
        void persist();
      }
    } catch {
      // Only JSON progress payloads are supported.
    }
  }
  if (data.type === 'note') {
    openNote(typeof data.text === 'string' ? data.text.slice(0, 4000) : '');
  }
  if (data.type === 'state' && typeof data.key === 'string' && data.key.length <= 200) {
    remember(data.key, data.value);
  }
});

retry.addEventListener('click', persist);
frame.src = viewUrl();
frame.addEventListener('load', () => {
  const loading = mount.querySelector('.view-loading');
  loading?.addEventListener('transitionend', () => loading.remove(), { once: true });
  loading?.classList.add('done');
}, { once: true });
mount.append(frame);

// The front page's recent row. Reloads within a few minutes count as one open,
// so they don't add sync traffic.
const openedKey = `theadoc-opened-at/${profile}/${slug}`;
const openedAt = Date.now();
let lastOpened = 0;
try {
  lastOpened = Number(localStorage.getItem(openedKey));
} catch {
  // Without local storage every load counts.
}
if (!(openedAt - lastOpened < 10 * 60_000)) {
  markOpened(slug, openedAt).then(() => {
    try {
      localStorage.setItem(openedKey, String(openedAt));
    } catch {
      // As above.
    }
  }, () => {});
}
