// The part of a view that talks to the world. A view works standalone: every
// message here is optional, and nothing waits for a reply.
//
// View → host (only when embedded):
//   { type: 'hello', protocol, activity }
//   { type: 'observation', event }     a complete learning event
//   { type: 'state', key, value }      a per-view preference changed
//   { type: 'height', value }          intrinsic content height
// Host → view:
//   { type: 'history', events, state } past events of this view and its stored state

/**
 * @typedef {{ kind: string, id: string, name?: string, statement?: string, text?: string }} LearningRecord
 * @typedef {{ kind: string, id: string }} TargetRef
 * @typedef {{
 *   kind: 'learning-event', id: string, type: 'engagement' | 'attempt', occurredAtMs: number,
 *   origin: { app: string, activity: string }, targets: TargetRef[], score?: number,
 * }} LearningEvent
 * @typedef {{
 *   id: string, title: string, kind: string, hash: string, source: string, sourceUrl?: string,
 *   license: string, licenseUrl?: string, notice?: string, inline?: string, sources: string[],
 * }} DatasetOption
 * @typedef {{ label: string, kind: string, options: DatasetOption[] }} SlotContext
 * @typedef {{
 *   protocol: 1, app: string, activity: string, type: 'engagement' | 'attempt',
 *   targets: LearningRecord[], defaults: string[], datasets: Record<string, SlotContext>,
 *   bulk?: string[],
 * }} ViewContext
 */

export const protocol = 1;
const element = document.getElementById('vizint-view');

/**
 * What the build tells the view about itself. A frame built without it, such
 * as a generated draft, still runs, but has no learning targets.
 * @type {ViewContext}
 */
export const context = element?.textContent
  ? JSON.parse(element.textContent)
  : { protocol, app: '', activity: '', type: 'engagement', targets: [], defaults: [], datasets: {} };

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
const prefix = `vizint/${context.activity || location.pathname}/`;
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

// History: this view's past learning events. A host may supply earlier ones;
// the view's own observations are always added.

/** @type {Map<string, LearningEvent>} */
const events = new Map();
/** @type {Set<(events: LearningEvent[]) => void>} */
const historyListeners = new Set();
let historyReceived = false;
/** @type {() => void} */
let resolveHistory = () => {};
const historyArrival = new Promise(resolve => { resolveHistory = () => resolve(undefined); });

/** Past events, oldest first. */
export function history() {
  return [...events.values()].sort((a, b) => a.occurredAtMs - b.occurredAtMs || a.id.localeCompare(b.id));
}

/** Calls back whenever a host delivers history. @param {(events: LearningEvent[]) => void} listener */
export function onHistory(listener) {
  historyListeners.add(listener);
  return () => { historyListeners.delete(listener); };
}

/**
 * Resolves once a host has sent history, at once when standalone, or after
 * `timeout` milliseconds. Use it to schedule the first exercise from what the
 * learner already did, without ever depending on a host.
 */
export function historyReady(timeout = 800) {
  if (!embedded || historyReceived) return Promise.resolve();
  return Promise.race([historyArrival, new Promise(resolve => setTimeout(resolve, timeout))]);
}

window.addEventListener('message', ({ source, data }) => {
  if (source !== window.parent || !embedded || !data || data.type !== 'history') return;
  if (Array.isArray(data.events)) {
    for (const event of data.events) {
      if (event?.kind === 'learning-event' && typeof event.id === 'string') events.set(event.id, event);
    }
  }
  if (data.state && typeof data.state === 'object') {
    for (const [key, value] of Object.entries(data.state)) memory.set(key, value);
  }
  historyReceived = true;
  resolveHistory();
  const list = history();
  for (const listener of historyListeners) listener(list);
});

// Learning targets and observations.

/**
 * A learning target this view declared: facts and skills by key, topics and
 * questions by name or text.
 * @param {'fact' | 'skill' | 'topic' | 'question'} kind
 * @param {string} keyOrName
 */
export function target(kind, keyOrName) {
  const wanted = keyOrName.toLowerCase();
  const found = context.targets.find(record => record.kind === kind && (
    kind === 'fact' || kind === 'skill'
      ? record.id === `key:${context.app}:${keyOrName}`
      : (record.name ?? record.text)?.toLowerCase() === wanted))
    ?? bulkReference(kind, `key:${context.app}:${keyOrName}`);
  if (!found) throw new Error(`This view declares no ${kind} ${keyOrName}`);
  return found;
}

/**
 * A fact or skill under one of the view's bulk prefixes. The view does not load
 * the bulk list: the host checks each event against it before storing.
 * @param {string} kind @param {string} id @returns {TargetRef | undefined}
 */
function bulkReference(kind, id) {
  if (kind !== 'fact' && kind !== 'skill') return undefined;
  const prefix = context.bulk?.find(prefix => id.startsWith(prefix));
  if (!prefix || id.length === prefix.length || id.normalize('NFC') !== id) return undefined;
  return { kind, id };
}

/** @param {(LearningRecord | TargetRef | string)[] | undefined} targets @returns {TargetRef[]} */
function references(targets) {
  return (targets ?? context.defaults).map(item => {
    const id = typeof item === 'string' ? item : item.id;
    const record = context.targets.find(candidate => candidate.id === id
      && (typeof item === 'string' || candidate.kind === item.kind))
      ?? (typeof item === 'string' ? undefined : bulkReference(item.kind, id));
    if (!record) throw new Error(`Unknown learning target ${id}`);
    return { kind: record.kind, id: record.id };
  });
}

/** @param {LearningEvent} event */
function emit(event) {
  events.set(event.id, event);
  post({ type: 'observation', event });
  return event;
}

/**
 * @param {'engagement' | 'attempt'} type
 * @param {{ targets?: (LearningRecord | TargetRef | string)[], activity?: string }} options
 * @returns {LearningEvent}
 */
function observation(type, { targets, activity }) {
  return {
    kind: 'learning-event', id: uuid(), type, occurredAtMs: Date.now(),
    origin: { app: context.app, activity: activity ?? context.activity }, targets: references(targets),
  };
}

const engaged = new Set();

/**
 * Records that the learner engaged with this view, once per page load and activity.
 * Pass an `activity` to record a distinct engagement, such as one step of a guided tour.
 * @param {{ targets?: (LearningRecord | TargetRef | string)[], activity?: string }} [options]
 */
export function engage(options = {}) {
  const key = options.activity ?? context.activity;
  if (engaged.has(key)) return;
  engaged.add(key);
  emit(observation('engagement', options));
}

/**
 * Records a graded attempt. The view grades; a host only stores the result.
 * @param {{ score: number, targets?: (LearningRecord | TargetRef | string)[], activity?: string }} attempt
 */
export function attempt({ score, ...options }) {
  if (!Number.isFinite(score) || score < 0 || score > 1) throw new Error('An attempt score must be between 0 and 1');
  return emit({ ...observation('attempt', options), score });
}

post({ type: 'hello', protocol, activity: context.activity });


/** @typedef {'practiced' | 'struggled' | 'interested'} TagSignal */
/** @typedef {{ tag: string, score: number }} TagMatch */

/** @param {string[]} tags @param {{signal: TagSignal, weight: number}} options */
export function rememberTags(tags, { signal, weight }) {
  post({ type: 'remember-tags', tags, signal, weight });
}

let tagRequest = 0;

/** @param {{signal: TagSignal, limit?: number}} options @returns {Promise<TagMatch[]>} */
export function recentTags({ signal, limit = 50 }) {
  if (!embedded) return Promise.resolve([]);
  const request = ++tagRequest;
  return new Promise(resolve => {
    /** @param {TagMatch[]} results */
    function finish(results) {
      clearTimeout(timer);
      removeEventListener('message', receive);
      resolve(results);
    }
    /** @param {MessageEvent} event */
    function receive({ source, data }) {
      if (source === window.parent && data?.type === 'tag-results' && data.request === request) {
        finish(Array.isArray(data.results) ? data.results : []);
      }
    }
    const timer = setTimeout(() => finish([]), 800);
    addEventListener('message', receive);
    post({ type: 'recent-tags', request, signal, limit });
  });
}
