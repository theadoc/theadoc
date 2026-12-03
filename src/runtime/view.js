/**
 * @typedef {{
 *   id: string, title: string, kind: string, hash: string, source: string, sourceUrl?: string,
 *   learners?: string[], license: string, licenseUrl?: string, notice?: string, inline?: string, sources: string[],
 * }} DatasetOption
 * @typedef {{ label: string, kind: string, options: DatasetOption[] }} SlotContext
 * @typedef {{
 *   slug: string, tags: string[], datasets: Record<string, SlotContext>,
 * }} ViewContext
 */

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

/**
 * @typedef {{id: string, at: number, data: any}} ProgressEntry
 */
/** @type {Map<string, ProgressEntry>} */
const entries = new Map((state.get('progress') ?? []).map((/** @type {ProgressEntry} */ entry) => [entry.id, entry]));
let ready = false;
/** @type {() => void} */
let resolveReady = () => {};
const arrival = new Promise(resolve => { resolveReady = () => resolve(undefined); });

export function historyReady(timeout = 800) {
  if (!embedded || ready) return Promise.resolve();
  return Promise.race([arrival, new Promise(resolve => setTimeout(resolve, timeout))]);
}

export const progress = {
  /** @param {Record<string, unknown>} data */
  append(data) {
    const entry = { id: uuid(), at: Date.now(), data };
    entries.set(entry.id, entry);
    if (embedded) post({ type: 'progress', id: entry.id, data });
    else state.set('progress', [...entries.values()]);
    return entry;
  },
  read() {
    return [...entries.values()].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  },
};

addEventListener('message', ({ source, data }) => {
  if (!embedded || source !== parent || data?.type !== 'history') return;
  for (const entry of data.entries ?? []) if (!entries.has(entry.id)) entries.set(entry.id, entry);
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
