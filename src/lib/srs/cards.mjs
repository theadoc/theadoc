// Card schedules rebuilt from review events (theadoc-core doc/core.md, "Cards
// and reviews"), imported as `theadoc/srs/cards`. Every app replays the same
// events the same way, so a card is due at the same time everywhere.
import { GRADES, isDue, rate } from './index.mjs';

/** Reviews before this come from an unset clock and are ignored. */
export const EARLIEST = Date.UTC(2025, 0, 1);

/**
 * Replays review events in `at` order. Events for cards not in `ids` (deleted
 * ones), with unknown grades or before EARLIEST are skipped.
 * @param {{ id: string, at: number, data: { card: string, grade: string } }[]} events
 * @param {Set<string>} ids
 * @returns {Map<string, import('ts-fsrs').Card>}
 */
export function schedule(events, ids) {
  const cards = new Map();
  const usable = events.filter(event => Number.isFinite(event?.at) && event.at >= EARLIEST
    && ids.has(event.data?.card) && GRADES.includes(event.data?.grade));
  usable.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const event of usable) rate(cards, event.data.card, new Date(event.at), event.data.grade);
  return cards;
}

/**
 * The cards to practise now: due ones, most overdue first, then new ones in id
 * order. Suspended cards are left out; with `tag`, only cards carrying it.
 * @template {{ id: string, suspended?: boolean, tags?: string[] }} C
 * @param {C[]} cards @param {Map<string, import('ts-fsrs').Card>} schedules @param {Date} now @param {string} [tag]
 * @returns {{ due: C[], fresh: C[] }}
 */
export function queue(cards, schedules, now, tag) {
  const active = cards.filter(card => !card.suspended && (!tag || card.tags?.includes(tag)));
  const due = active.filter(card => isDue(schedules.get(card.id), now))
    .sort((a, b) => schedules.get(a.id).due.getTime() - schedules.get(b.id).due.getTime());
  const fresh = active.filter(card => !schedules.has(card.id)).sort((a, b) => (a.id < b.id ? -1 : 1));
  return { due, fresh };
}
