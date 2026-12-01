// A view's learning events as replays need them, imported by views as
// `vizint/events`. Replays rebuild learner state from these on every load, so
// a change here changes every learner's state in every view using it.
// scripts/replay.test.mjs pins the results.

/**
 * @typedef {{ id: string, kind: string, type: string, occurredAtMs: number, score?: number,
 *   origin: { app: string, activity: string }, targets: { kind: string, id: string }[] }} Event
 * @typedef {{
 *   activity: string, app?: string, types?: string[], scored?: (score: number | undefined) => boolean,
 * }} EventFilter
 */

/**
 * Learning events whose activity starts with `activity`, each id once (the
 * last copy wins), oldest first (ties by id). Attempts must pass `scored`, by
 * default any finite score.
 * @template {Event} E
 * @param {E[]} records
 * @param {EventFilter} filter
 * @returns {E[]}
 */
export function learningEvents(records, { activity, app, types = ['attempt'], scored = Number.isFinite }) {
  return [...new Map(records.filter(event => event.kind === 'learning-event' && types.includes(event.type)
    && (event.type !== 'attempt' || scored(event.score))
    && (app === undefined || event.origin.app === app) && event.origin.activity.startsWith(activity))
    .map(event => [event.id, event])).values()]
    .sort((a, b) => a.occurredAtMs - b.occurredAtMs || a.id.localeCompare(b.id));
}
