// Learning signals: what a learner did with which things, reported by views
// and read by other views as hints. Pure functions, shared by the view
// runtime, the site host, storage, the learner page and the build scripts.
//
// A ref names a thing as `namespace:value`, e.g. `topic:bezier curves`,
// `vie-word:xin chào` or `wikidata:Q64`. Namespaces are not registered
// anywhere: they exist because views use them (see doc/signals-graph.md).
//
// Signals are kept as one bucket per (source view, ref, UTC day) that sums
// the day's effort and scores. Readers decay buckets by age and add them up.
import { folds } from './casefold.mjs';

export const DAY = 86_400_000;
export const HALF_LIFE = 7 * DAY;
export const KEEP_DAYS = 90;
export const MAX_REFS = 32;
export const MAX_VALUE = 160;
export const MAX_LABEL = 160;
export const NAMESPACE = /^[a-z][a-z0-9-]{0,31}$/u;
const prefix = 'theadoc/signal/v1/';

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
 * @typedef {{ about: About[], effort: number, score?: number }} Observation
 * @typedef {{
 *   v: 1, source: string, ref: string, label?: string, day: number,
 *   effort: number, scored: number, scoreSum: number, count: number, last: number,
 * }} Bucket
 * @typedef {{
 *   ref: string, ns: string, label: string, effort: number, scored: number,
 *   meanScore: number | null, count: number, last: number, sources: string[],
 * }} Summary
 */

/**
 * Validates what a view reports. Refs are normalized and deduplicated;
 * anything malformed rejects the whole observation.
 * @param {unknown} input @returns {Observation | undefined}
 */
export function observation(input) {
  if (!input || typeof input !== 'object') return undefined;
  const { about, effort = 1, score } = /** @type {Record<string, unknown>} */ (input);
  if (!Array.isArray(about) || !about.length || about.length > MAX_REFS) return undefined;
  if (typeof effort !== 'number' || !(effort > 0 && effort <= 1)) return undefined;
  if (score !== undefined && (typeof score !== 'number' || !(score >= 0 && score <= 1))) return undefined;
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
  return { about: [...refs.values()], effort, ...(score === undefined ? {} : { score }) };
}

/** @param {number} at */
export const dayOf = at => Math.floor(at / DAY);

/** @param {Pick<Bucket, 'source' | 'ref' | 'day'>} bucket */
export const bucketKey = ({ source, ref, day }) => prefix + JSON.stringify([source, ref, day]);

/** @param {string} key */
export const isBucketKey = key => key.startsWith(prefix);

/** @param {Bucket} bucket @param {number} now */
export const expired = (bucket, now) => bucket.day < dayOf(now) - KEEP_DAYS;

/**
 * The buckets an observation from `source` at `at` adds to or creates.
 * @param {(key: string) => Bucket | undefined} current
 * @param {string} source @param {Observation} observed @param {number} at
 * @returns {Bucket[]}
 */
export function addObservation(current, source, observed, at) {
  const day = dayOf(at);
  return observed.about.map(({ ref, label }) => {
    const previous = current(bucketKey({ source, ref, day }));
    const scored = observed.score === undefined ? 0 : observed.effort;
    return {
      v: 1, source, ref, day,
      ...(label ?? previous?.label ? { label: label ?? previous?.label } : {}),
      effort: (previous?.effort ?? 0) + observed.effort,
      scored: (previous?.scored ?? 0) + scored,
      scoreSum: (previous?.scoreSum ?? 0) + scored * (observed.score ?? 0),
      count: (previous?.count ?? 0) + 1,
      last: Math.max(previous?.last ?? 0, at),
    };
  });
}

/** @param {unknown} value @returns {value is Bucket} */
export function isBucket(value) {
  const b = /** @type {Bucket} */ (value);
  return !!b && typeof b === 'object' && b.v === 1 && typeof b.source === 'string' && typeof b.ref === 'string'
    && [b.day, b.effort, b.scored, b.scoreSum, b.count, b.last].every(Number.isFinite);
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
 * Decays buckets by age and sums them per ref, most effort first.
 * @param {Bucket[]} buckets
 * @param {{ now?: number, halfLife?: number, exclude?: string, ns?: string | string[], refs?: string[], limit?: number }} [options]
 * @returns {Summary[]}
 */
export function summarize(buckets, { now = Date.now(), halfLife = HALF_LIFE, exclude, ns, refs, limit = Infinity } = {}) {
  const normalized = refs?.map(normalizeRef).filter(ref => ref !== undefined);
  /** @type {Map<string, Summary & { scoreSum: number, sourceSet: Set<string>, labelAt: number }>} */
  const totals = new Map();
  for (const bucket of buckets) {
    if (!isBucket(bucket) || bucket.source === exclude || expired(bucket, now)) continue;
    if (!matches(bucket.ref, { ns, refs: normalized })) continue;
    const decay = 2 ** (-Math.max(0, now - bucket.last) / halfLife);
    const total = totals.get(bucket.ref) ?? {
      ref: bucket.ref, ns: bucket.ref.slice(0, bucket.ref.indexOf(':')), label: '', effort: 0, scored: 0,
      meanScore: null, count: 0, last: 0, sources: [], scoreSum: 0, sourceSet: new Set(), labelAt: -Infinity,
    };
    total.effort += bucket.effort * decay;
    total.scored += bucket.scored * decay;
    total.scoreSum += bucket.scoreSum * decay;
    total.count += bucket.count;
    total.last = Math.max(total.last, bucket.last);
    total.sourceSet.add(bucket.source);
    if (bucket.label && bucket.last > total.labelAt) {
      total.label = bucket.label;
      total.labelAt = bucket.last;
    }
    totals.set(bucket.ref, total);
  }
  return [...totals.values()]
    .map(({ scoreSum, sourceSet, labelAt: _, ...summary }) => ({
      ...summary,
      label: summary.label || summary.ref.slice(summary.ns.length + 1),
      meanScore: summary.scored > 1e-9 ? scoreSum / summary.scored : null,
      sources: [...sourceSet].sort(),
    }))
    .sort((a, b) => b.effort - a.effort || a.ref.localeCompare(b.ref, 'en'))
    .slice(0, limit);
}
