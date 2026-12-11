// Daily challenges shared by game-like views, imported as `theadoc/daily`.
// A daily is one short round per calendar day, the same for everyone: views
// seed it from the date, never from the learner's history, so friends can
// compare by sharing a line of text. Each view owns its round, scoring and UI.
//
// Progress convention: per-item entries stay as the view writes them, plus
// `daily: number`, so a daily counts as practice. A finished daily appends one
// summary entry `{ daily: { number, score, max, seconds, cells } }`.

/** The first daily: number 1. */
const LAUNCH = Date.UTC(2026, 11, 8);
const DAY = 86400000;

/**
 * Today's daily in the learner's own calendar.
 * @param {Date} [now]
 * @returns {{ number: number, key: string }}
 */
export function today(now = new Date()) {
  const key = now.toLocaleDateString('en-CA');
  const [y, m, d] = key.split('-').map(Number);
  // Calendar days, counted in UTC so daylight saving cannot shift them.
  return { number: Math.round((Date.UTC(y, m - 1, d) - LAUNCH) / DAY) + 1, key };
}

/**
 * A deterministic random generator for a key, such as `city-map/world-cities/2026-12-08`.
 * @param {string} key
 * @returns {() => number}
 */
export function seeded(key) {
  // cyrb53-style string hash into a mulberry32 generator.
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  let a = h1 >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Whether the page was opened for the daily, as in `view.html#daily`. */
export const dailyRequested = () => new URLSearchParams(location.hash.slice(1)).has('daily');

/**
 * A link that opens today's daily: the view's page on the site, or the file
 * itself. Name the datasets the daily depends on, such as `{ map: 'world-countries' }`,
 * so friends get the same round and a view with a setup screen starts at once.
 * @param {Record<string, string>} [slots]
 */
export function dailyLink(slots = {}) {
  const url = new URL(location.href);
  if (url.protocol.startsWith('http')) url.pathname = url.pathname.replace(/view\.html$/, '');
  url.hash = new URLSearchParams({ daily: '', ...slots }).toString().replace(/^daily=/, 'daily');
  return url.href;
}

/** @param {number} seconds */
export const formatSeconds = seconds => {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

/**
 * @typedef {{ number: number, score: number, max: number, seconds: number, cells: string }} DailyResult
 */

/**
 * The text a learner shares: title, number, score, time, one cell per item, link.
 * @param {{ title: string, slots?: Record<string, string> } & DailyResult} result
 */
export function shareText({ title, number, score, max, seconds, cells, slots }) {
  const n = (/** @type {number} */ value) => value.toLocaleString('en');
  return `${title} #${number} — ${n(score)} / ${n(max)} · ${formatSeconds(seconds)}\n${cells}\n${dailyLink(slots)}`;
}

/**
 * The summary of a finished daily in a view's learning events (their `data.daily`), if there is one.
 * @param {{ data?: any }[]} entries @param {number} number
 * @returns {DailyResult | undefined}
 */
export function playedDaily(entries, number) {
  for (let i = entries.length - 1; i >= 0; i--) {
    const daily = entries[i].data?.daily;
    if (daily && typeof daily === 'object' && daily.number === number) return daily;
  }
  return undefined;
}

/**
 * A share button: the system share sheet, else the clipboard, else the text
 * shown selected so the learner can copy it.
 * @param {string} text
 */
export function shareButton(text) {
  const wrap = document.createElement('div');
  wrap.className = 'daily-share';
  const button = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Share result' });
  const note = Object.assign(document.createElement('span'), { className: 'daily-share-note' });
  note.setAttribute('role', 'status');
  const fallback = Object.assign(document.createElement('textarea'), { readOnly: true, value: text, rows: 3, hidden: true });
  fallback.setAttribute('aria-label', 'Result to copy');
  button.addEventListener('click', async () => {
    try {
      if (navigator.share) { await navigator.share({ text }); return; }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(text);
      note.textContent = 'Copied';
      return;
    } catch {
      // Clipboard blocked: show the text instead.
    }
    fallback.hidden = false;
    fallback.focus();
    fallback.select();
    note.textContent = 'Copy this text';
  });
  wrap.append(button, note, fallback);
  return wrap;
}
