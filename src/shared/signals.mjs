// Learning signals: what a learner did with which things, as theadoc-core
// learning events, read by other views as hints. Pure functions, shared by the
// view runtime, the site host, storage, the learner page and the build scripts.
//
// A ref names a thing as `namespace:value`, e.g. `topic:bezier curves`,
// `vie-word:xin chào` or `wikidata:Q64`. Namespaces are not registered
// anywhere: they exist because views use them (see doc/signals-graph.md).
//
// Every event is kept (theadoc-core doc/core.md, "Learning events"); readers
// decay events by age and add them up per ref.
import { folds } from './casefold.mjs';

export const DAY = 86_400_000;
export const HALF_LIFE = 7 * DAY;
export const MAX_REFS = 32;
export const MAX_VALUE = 160;
export const MAX_LABEL = 160;
export const NAMESPACE = /^[a-z][a-z0-9-]{0,31}$/u;

// Unicode White_Space, as in theadoc-core's name identity.
const whiteSpace = new RegExp(`[${[0x9, 0xa, 0xb, 0xc, 0xd, 0x20, 0x85, 0xa0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003,
  0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000]
  .map(code => String.fromCodePoint(code)).join('')}]+`, 'gu');

/** NFC, White_Space runs collapsed to one space, trimmed. @param {string} value */
export const tidy = value => value.normalize('NFC').replace(whiteSpace, ' ').trim();

/** Unicode full case folding without Turkic tailoring, then NFC. @param {string} value */
export function caseFold(value) {
  let out = '';
  for (const char of value) out += folds.get(char) ?? char.toLowerCase();
  return out.normalize('NFC');
}

/**
 * The theadoc-core identity of a topic or artifact named `name`.
 * @param {string} name @returns {string | undefined}
 */
export function nameId(name) {
  const key = caseFold(tidy(name));
  if (!key) return undefined;
  return 'name:' + Array.from(new TextEncoder().encode(key), byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Splits and normalizes a ref, or returns undefined when it is malformed.
 * Values are tidied and case-folded; Wikidata IDs are upper-cased instead.
 * @param {unknown} ref @returns {{ ns: string, value: string, ref: string } | undefined}
 */
export function parseRef(ref) {
  if (typeof ref !== 'string') return undefined;
  const colon = ref.indexOf(':');
  if (colon < 1) return undefined;
  const ns = ref.slice(0, colon);
  if (!NAMESPACE.test(ns)) return undefined;
  const raw = tidy(ref.slice(colon + 1));
  const value = ns === 'wikidata' ? raw.toUpperCase() : caseFold(raw);
  if (!value || value.length > MAX_VALUE) return undefined;
  if (ns === 'wikidata' && !/^Q[1-9][0-9]*$/u.test(value)) return undefined;
  return { ns, value, ref: `${ns}:${value}` };
}

/** @param {unknown} ref @returns {string | undefined} */
export const normalizeRef = ref => parseRef(ref)?.ref;

/** The ref of a topic name, as a manifest tag gives it. @param {string} name */
export const topicRef = name => normalizeRef(`topic:${name}`);

/**
 * @typedef {{ ref: string, label?: string }} About
 * @typedef {-2 | -1 | 1 | 2} Score
 * @typedef {{ about: About[], score?: Score, data?: Record<string, any> }} Report
 * @typedef {{ kind: 'learningEvent', id: string, at: number, about: About[], score?: Score, source: string, data?: Record<string, any> }} LearningEvent
 * @typedef {{
 *   ref: string, ns: string, label: string, effort: number, scored: number,
 *   meanScore: number | null, count: number, last: number, sources: string[],
 * }} Summary
 */

/** The scores a learning event can carry: -2 again, -1 hard, 1 good, 2 easy; -1/1 wrong/right. */
export const SCORES = [-2, -1, 1, 2];

/**
 * Validates what a view reports. Refs are normalized and deduplicated;
 * anything malformed rejects the whole report.
 * @param {unknown} input @returns {Report | undefined}
 */
export function report(input) {
  if (!input || typeof input !== 'object') return undefined;
  const { about, score, data } = /** @type {Record<string, unknown>} */ (input);
  if (!Array.isArray(about) || !about.length || about.length > MAX_REFS) return undefined;
  if (score !== undefined && !SCORES.includes(/** @type {number} */ (score))) return undefined;
  if (data !== undefined && (!data || typeof data !== 'object' || Array.isArray(data))) return undefined;
  /** @type {Map<string, About>} */
  const refs = new Map();
  for (const item of about) {
    const given = typeof item === 'string' ? { ref: item } : item;
    if (!given || typeof given !== 'object') return undefined;
    const ref = normalizeRef(given.ref);
    if (!ref || (given.label !== undefined && typeof given.label !== 'string')) return undefined;
    const label = given.label === undefined ? undefined : tidy(given.label).slice(0, MAX_LABEL);
    refs.set(ref, label ? { ref, label } : refs.get(ref) ?? { ref });
  }
  return {
    about: [...refs.values()],
    ...(score === undefined ? {} : { score: /** @type {Score} */ (score) }),
    ...(data === undefined ? {} : { data: /** @type {Record<string, unknown>} */ (data) }),
  };
}

/**
 * The learning event a source records for a report.
 * @param {Report} reported @param {string} source @param {number} at @param {string} id
 * @returns {LearningEvent}
 */
export const learningEvent = (reported, source, at, id) => ({ kind: 'learningEvent', id, at, ...reported, source });

/** @param {unknown} value @returns {value is LearningEvent} */
export function isLearningEvent(value) {
  const e = /** @type {LearningEvent} */ (value);
  return !!e && typeof e === 'object' && e.kind === 'learningEvent' && typeof e.id === 'string'
    && Number.isFinite(e.at) && typeof e.source === 'string' && Array.isArray(e.about)
    && (e.score === undefined || SCORES.includes(e.score));
}

/**
 * Whether a ref matches a query: a namespace, a list of refs, or both.
 * @param {string} ref @param {{ ns?: string | string[], refs?: string[] }} filter
 */
export function matches(ref, { ns, refs }) {
  const namespaces = ns === undefined ? undefined : [ns].flat();
  if (namespaces && !namespaces.some(name => ref.startsWith(name + ':'))) return false;
  return !refs || refs.includes(ref);
}

/**
 * Decays events by age and sums them per ref, most effort first. Each event
 * counts 1; `meanScore` is the decayed share of scored events that succeeded.
 * @param {LearningEvent[]} events
 * @param {{ now?: number, halfLife?: number, exclude?: string, ns?: string | string[], refs?: string[], limit?: number }} [options]
 * @returns {Summary[]}
 */
export function summarize(events, { now = Date.now(), halfLife = HALF_LIFE, exclude, ns, refs, limit = Infinity } = {}) {
  const normalized = refs?.map(normalizeRef).filter(ref => ref !== undefined);
  /** @type {Map<string, Summary & { succeeded: number, sourceSet: Set<string>, labelAt: number }>} */
  const totals = new Map();
  for (const event of events) {
    if (!isLearningEvent(event) || event.source === exclude) continue;
    const decay = 2 ** (-Math.max(0, now - event.at) / halfLife);
    for (const { ref, label } of event.about) {
      if (typeof ref !== 'string' || !matches(ref, { ns, refs: normalized })) continue;
      const total = totals.get(ref) ?? {
        ref, ns: ref.slice(0, ref.indexOf(':')), label: '', effort: 0, scored: 0,
        meanScore: null, count: 0, last: 0, sources: [], succeeded: 0, sourceSet: new Set(), labelAt: -Infinity,
      };
      total.effort += decay;
      if (event.score !== undefined) {
        total.scored += decay;
        if (event.score > 0) total.succeeded += decay;
      }
      total.count += 1;
      total.last = Math.max(total.last, event.at);
      total.sourceSet.add(event.source);
      if (label && event.at > total.labelAt) {
        total.label = label;
        total.labelAt = event.at;
      }
      totals.set(ref, total);
    }
  }
  return [...totals.values()]
    .map(({ succeeded, sourceSet, labelAt: _, ...summary }) => ({
      ...summary,
      label: summary.label || summary.ref.slice(summary.ns.length + 1),
      meanScore: summary.scored > 1e-9 ? succeeded / summary.scored : null,
      sources: [...sourceSet].sort(),
    }))
    .sort((a, b) => b.effort - a.effort || a.ref.localeCompare(b.ref, 'en'))
    .slice(0, limit);
}
