import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDue, retrievability, review } from 'theadoc/srs';

// Every spaced-repetition view replays its history through these helpers on
// each load, so these values are learners' schedules. Change them only on
// purpose, knowing that every learner's due dates move with them.

const day = (/** @type {number} */ d) => new Date(Date.UTC(2026, 0, d, 12));
/** @param {Map<string, import('theadoc/srs').Card>} cards @param {string} key */
const summary = (cards, key) => {
  const card = /** @type {import('theadoc/srs').Card} */ (cards.get(key));
  return { due: card.due.toISOString(), stability: +card.stability.toFixed(4), difficulty: +card.difficulty.toFixed(4), reps: card.reps };
};

test('reviews pin FSRS card states for a fixed history', () => {
  /** @type {Map<string, import('theadoc/srs').Card>} */
  const cards = new Map();
  review(cards, 'missed-first', day(1), -2);
  review(cards, 'missed-first', day(2), 1);
  review(cards, 'missed-first', day(3), 1);
  review(cards, 'recalled', day(2), 1);
  review(cards, 'recalled', day(5), 1);
  review(cards, 'once', day(9), 1);
  assert.deepEqual(summary(cards, 'missed-first'),
    { due: '2026-01-07T12:00:00.000Z', stability: 4.4748, difficulty: 6.3909, reps: 3 });
  assert.deepEqual(summary(cards, 'recalled'),
    { due: '2026-01-19T12:00:00.000Z', stability: 13.8269, difficulty: 2.1112, reps: 2 });
  assert.deepEqual(summary(cards, 'once'),
    { due: '2026-01-09T12:10:00.000Z', stability: 2.3065, difficulty: 2.1181, reps: 1 });
});

test('a negative score is a lapse, and due and recall follow the card', () => {
  /** @type {Map<string, import('theadoc/srs').Card>} */
  const cards = new Map();
  review(cards, 'k', day(1), -2);
  assert.deepEqual(summary(cards, 'k'), { due: '2026-01-01T12:01:00.000Z', stability: 0.212, difficulty: 6.4133, reps: 1 });
  const card = cards.get('k');
  assert.equal(isDue(undefined, day(30)), false);
  assert.equal(isDue(card, day(1)), false);
  assert.equal(isDue(card, day(2)), true);
  assert.ok(retrievability(/** @type {any} */ (card), day(2)) < retrievability(/** @type {any} */ (card), new Date(day(1).getTime() + 60_000)));
});

test('the four scores are Again, Hard, Good and Easy, and nothing else is', () => {
  const dues = [-2, -1, 1, 2].map(score => {
    const cards = new Map();
    review(cards, 'k', day(1), /** @type {-2 | -1 | 1 | 2} */ (score));
    return cards.get('k').due.getTime();
  });
  assert.deepEqual([...dues].sort((a, b) => a - b), dues);
  assert.throws(() => review(new Map(), 'k', day(1), /** @type {any} */ (0)));
  assert.throws(() => review(new Map(), 'k', day(1), /** @type {any} */ (0.6)));
});
