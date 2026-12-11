/**
 * @typedef {{
 *   id: string, title: string, kind: string, hash: string, source: string, sourceUrl?: string,
 *   name?: string, language?: string, drawing?: string,
 *   learners?: string[], license: string, licenseUrl?: string, notice?: string, inline?: string, sources: string[],
 * }} DatasetOption
 * @typedef {{ label: string, kind: string, options: DatasetOption[] }} SlotContext
 * @typedef {{
 *   slug: string, tags: string[], datasets: Record<string, SlotContext>,
 * }} ViewContext
 */

import { learningEvent, report, summarize } from '../shared/signals.mjs';

const element = document.getElementById('theadoc-view');

/**
 * What the build tells the view about itself. A frame built without it, such
 * as a generated draft, still runs with an empty catalog context.
 * @type {ViewContext}
 */
export const context = element?.textContent
  ? JSON.parse(element.textContent)
  : { slug: '', tags: [], datasets: {} };

export const embedded = window.parent !== window;

/** @param {Record<string, unknown>} message */
function post(message) {
  if (embedded) window.parent.postMessage(message, '*');
}

function uuid() {
  if (globalThis.isSecureContext && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// State: small per-view preferences, kept in localStorage where the view may
// use it, in memory otherwise, and mirrored to a host that stores them.

/** @type {Storage | undefined} */
let storage;
try {
  storage = window.localStorage;
  void storage.length;
} catch {
  storage = undefined;
}
const prefix = `vizint/${context.slug || location.pathname}/`;
/** @type {Map<string, unknown>} */
const memory = new Map();

export const state = {
  /** @param {string} key @returns {any} */
  get(key) {
    if (memory.has(key)) return memory.get(key);
    try {
      const stored = storage?.getItem(prefix + key);
      return stored == null ? undefined : JSON.parse(stored);
    } catch {
      return undefined;
    }
  },
  /** @param {string} key @param {unknown} value */
  set(key, value) {
    memory.set(key, value);
    try {
      storage?.setItem(prefix + key, JSON.stringify(value));
    } catch {
      // Storage can be full or blocked; memory still holds the value.
    }
    post({ type: 'state', key, value });
  },
};

// Learning events: everything the learner does, as theadoc-core learning
// events. The host stores them and hands the view its own on load; other
// views read them as hints through `query`. See doc/signals.md.

/**
 * @typedef {string | { ref: string, label?: string }} About
 * @typedef {import('../shared/signals.mjs').LearningEvent} LearningEvent
 * @typedef {import('../shared/signals.mjs').Summary} SignalSummary
 */

/** This view's source in the events it records. */
export const source = `theadoc/${context.slug || 'draft'}`;

/** @type {Map<string, LearningEvent>} */
const events = new Map((state.get('events') ?? []).map((/** @type {LearningEvent} */ event) => [event.id, event]));
let ready = false;
/** @type {() => void} */
let resolveReady = () => {};
const arrival = new Promise(resolve => { resolveReady = () => resolve(undefined); });

export function historyReady(timeout = 800) {
  if (!embedded || ready) return Promise.resolve();
  return Promise.race([arrival, new Promise(resolve => setTimeout(resolve, timeout))]);
}

/** The view's own events, oldest first. @returns {LearningEvent[]} */
export function history() {
  return [...events.values()].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

/** The view's own topics, from its manifest tags. */
export const topics = context.tags.map(tag => ({ ref: `topic:${tag}`, label: tag }));

/** @type {Map<string, number>} */
const lastPlay = new Map();
const PLAY_GAP = 30_000;

/**
 * Records what the learner did. `about` defaults to the view's topics. Give a
 * `score` when the work was assessed: -1 or 1 for wrong or right, or -2, -1, 1,
 * 2 (again, hard, good, easy) when the view tells more. Leave it out for
 * playing around or reading. `data` holds details only this view reads back.
 * Repeats about the same things within half a minute with neither score nor
 * data are dropped, so a view may call this on every drag. Returns the event, or undefined when it
 * was malformed or dropped.
 * @param {{ about?: About[], score?: -2 | -1 | 1 | 2, data?: Record<string, unknown> }} [options]
 * @returns {LearningEvent | undefined}
 */
export function learn({ about = topics, score, data } = {}) {
  const reported = report({ about, score, data });
  if (!reported) {
    console.warn('learn: ignored a malformed event', { about, score, data });
    return undefined;
  }
  const now = Date.now();
  if (score === undefined && data === undefined) {
    const key = reported.about.map(item => item.ref).join('\n');
    if (now - (lastPlay.get(key) ?? -Infinity) < PLAY_GAP) return undefined;
    lastPlay.set(key, now);
  }
  const event = learningEvent(reported, source, now, uuid());
  events.set(event.id, event);
  if (embedded) post({ type: 'learn', event });
  else state.set('events', history());
  return event;
}

addEventListener('message', ({ source, data }) => {
  if (!embedded || source !== parent || data?.type !== 'history') return;
  for (const event of data.events ?? []) if (!events.has(event.id)) events.set(event.id, event);
  for (const [key, value] of Object.entries(data.state ?? {})) memory.set(key, value);
  ready = true;
  resolveReady();
});

// The host's notices (the credit, a failed save) float over the view's bottom
// edge; it says how far up they reach, and views may lift their controls by
// var(--theadoc-notice-clearance).
addEventListener('message', ({ source, data }) => {
  if (!embedded || source !== parent || data?.type !== 'insets') return;
  const bottom = Number(data.bottom);
  const px = Number.isFinite(bottom) ? Math.min(Math.max(bottom, 0), innerHeight / 2) : 0;
  document.documentElement.style.setProperty('--theadoc-notice-clearance', `${px}px`);
});

post({ type: 'hello' });

/**
 * Offers the learner a note about this view, prefilled with `text`. The host
 * asks the learner to confirm, so nothing is stored without them. Returns false
 * when there is no host to ask.
 * @param {string} [text]
 */
export function suggestNote(text = '') {
  if (!embedded) return false;
  post({ type: 'note', text: String(text).slice(0, 4000) });
  return true;
}

let signalRequest = 0;

/**
 * Signals from other views (and this one with `own`), decayed by age and
 * summed per ref, most effort first. Empty without a host: use the results
 * only to rank or highlight, never to decide what is correct.
 * @param {{ ns?: string | string[], refs?: string[], own?: boolean, limit?: number }} [options]
 * @returns {Promise<SignalSummary[]>}
 */
export function query({ ns, refs, own = false, limit = 50 } = {}) {
  if (!embedded) return Promise.resolve([]);
  const request = ++signalRequest;
  return new Promise(resolve => {
    /** @param {SignalSummary[]} results */
    function finish(results) {
      clearTimeout(timer);
      removeEventListener('message', receive);
      resolve(results);
    }
    /** @param {MessageEvent} event */
    function receive({ source: sender, data }) {
      if (sender !== window.parent || data?.type !== 'signal-results' || data.request !== request) return;
      const found = Array.isArray(data.events) ? data.events : [];
      finish(summarize(found, { ns, refs, limit, exclude: own ? undefined : source }));
    }
    const timer = setTimeout(() => finish([]), 800);
    addEventListener('message', receive);
    post({ type: 'signals', request, ns, refs });
  });
}
