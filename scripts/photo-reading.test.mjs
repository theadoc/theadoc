import assert from 'node:assert/strict';
import test from 'node:test';
import { RECENT_DAYS, byPhoto, lastRead, photoHints, pickPhoto } from '../src/views/photo-reading/picker.mjs';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 5);
const sentences = [
  { photo: 'a', text: 'a1', words: ['cane', 'nero'] },
  { photo: 'b', text: 'b1', words: ['gatto'] },
  { photo: 'a', text: 'a2', words: ['cane', 'correre'] },
  { photo: 'c', text: 'c1', words: ['albero'] },
];

test('groups sentence indexes by photo in dataset order', () => {
  assert.deepEqual([...byPhoto(sentences)], [['a', [0, 2]], ['b', [1]], ['c', [3]]]);
});

test('lastRead keeps the latest reading per photo of the language only', () => {
  const entries = [
    { at: new Date(now - 3 * DAY).toISOString(), data: { language: 'ita', photo: 'a' } },
    { at: new Date(now - 1 * DAY).toISOString(), data: { language: 'ita', photo: 'a' } },
    { at: new Date(now - 2 * DAY).toISOString(), data: { language: 'ita', photo: 'a' } },
    { at: new Date(now).toISOString(), data: { language: 'vie', photo: 'b' } },
    { at: 'not a date', data: { language: 'ita', photo: 'c' } },
  ];
  assert.deepEqual([...lastRead(entries, 'ita')], [['a', now - DAY]]);
});

test('photoHints sums struggle over each photo’s distinct words', () => {
  const hints = photoHints(sentences, new Map([['cane', 0.5], ['correre', 0.25], ['albero', 0]]));
  assert.deepEqual([...hints], [['a', 0.75]]);
});

test('skips photos read recently and the current photo', () => {
  const read = new Map([['a', now - DAY], ['b', now - (RECENT_DAYS + 1) * DAY]]);
  for (const roll of [0, 0.5, 0.99]) {
    assert.equal(pickPhoto(['a', 'b', 'c'], read, new Map(), { now, current: 'c', random: () => roll }), 'b');
  }
});

test('weights fresh photos by 1 + hint', () => {
  const hints = new Map([['b', 3]]);
  // Weights a 1, b 4, c 1: rolls below 1/6 pick a, below 5/6 b, the rest c.
  const pick = (/** @type {number} */ roll) => pickPhoto(['a', 'b', 'c'], new Map(), hints, { now, random: () => roll });
  assert.equal(pick(0.1), 'a');
  assert.equal(pick(0.2), 'b');
  assert.equal(pick(0.8), 'b');
  assert.equal(pick(0.9), 'c');
});

test('falls back to the least recently read photo, then to the current one', () => {
  const read = new Map([['a', now - DAY], ['b', now - 3 * DAY], ['c', now - 2 * DAY]]);
  assert.equal(pickPhoto(['a', 'b', 'c'], read, new Map(), { now, current: 'b' }), 'c');
  assert.equal(pickPhoto(['a'], read, new Map(), { now, current: 'a' }), 'a');
  assert.equal(pickPhoto([], read, new Map(), { now }), undefined);
});
