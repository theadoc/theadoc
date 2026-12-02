// FSRS card reviews shared by spaced-repetition views, imported as
// `theadoc/srs`. Views replay their history through `review` on every load, so
// a change here changes every learner's schedule in every view using it.
// scripts/replay.test.mjs pins the results on fixed histories.

import { createEmptyCard, fsrs, Rating } from 'ts-fsrs';

/** @typedef {import('ts-fsrs').Card} Card */

/** Attempts at or above this score count as recalled. */
export const PASS = 0.5;

const scheduler = fsrs();

/**
 * Reviews the card under `key` with an attempt's score at `date`, starting a
 * new card if there is none.
 * @template K
 * @param {Map<K, Card>} cards
 * @param {K} key
 * @param {Date} date
 * @param {number} score
 */
export function review(cards, key, date, score) {
  const rating = score >= PASS ? Rating.Good : Rating.Again;
  cards.set(key, scheduler.next(cards.get(key) ?? createEmptyCard(date), date, rating).card);
}

/** Whether a card exists and is due. @param {Card | undefined} card @param {Date} now */
export const isDue = (card, now) => Boolean(card && card.due.getTime() <= now.getTime());

/** The probability of recall now. @param {Card} card @param {Date} now */
export const retrievability = (card, now) => scheduler.get_retrievability(card, now, false);
