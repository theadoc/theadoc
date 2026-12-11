// Card schedules derived from learning events (theadoc-core doc/core.md),
// imported as `theadoc/srs/cards`. A review is an event about `card:<id>`.
import { isDue, review } from './index.mjs';

/**
 * Replays the scored events about cards in `ids` in `at` order (ties by id);
 * events of deleted cards and other events are skipped.
 * @param {{ id: string, at: number, about: { ref: string }[], score?: -2 | -1 | 1 | 2 }[]} events
 * @param {Set<string>} ids
 * @returns {Map<string, import('ts-fsrs').Card>}
 */
export function schedule(events, ids) {
  const cards = new Map();
  const reviews = events.flatMap(event => event.score === undefined ? []
    : event.about.filter(({ ref }) => ref.startsWith('card:') && ids.has(ref.slice(5)))
      .map(({ ref }) => ({ card: ref.slice(5), event })));
  reviews.sort((a, b) => a.event.at - b.event.at || (a.event.id < b.event.id ? -1 : a.event.id > b.event.id ? 1 : 0));
  for (const { card, event } of reviews) review(cards, card, new Date(event.at), /** @type {-2 | -1 | 1 | 2} */ (event.score));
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
