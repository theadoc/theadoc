import assert from 'node:assert/strict';
import test from 'node:test';
import { RECENT_DAYS, byPhoto, lastRead, pickSentence, sentenceHint } from '../src/views/photo-reading/picker.mjs';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 5);
const sentences = [
  { photo: 'a', text: 'a0', words: ['cane', 'nero', 'cane'] },
  { photo: 'b', text: 'b0', words: ['gatto'] },
  { photo: 'a', text: 'a1', words: ['cane', 'correre'] },
  { photo: 'c', text: 'c0', words: ['albero'] },
];
const photos = byPhoto(sentences);
const none = () => 0;

test('groups sentence indexes by photo in dataset order', () => {
  assert.deepEqual([...photos], [['a', [0, 2]], ['b', [1]], ['c', [3]]]);
});

test('lastRead keeps the latest reading per sentence of the language only', () => {
  const entries = [
    { at: new Date(now - 3 * DAY).toISOString(), data: { language: 'ita', photo: 'a', sentence: 1 } },
    { at: new Date(now - 1 * DAY).toISOString(), data: { language: 'ita', photo: 'a', sentence: 1 } },
    { at: new Date(now - 2 * DAY).toISOString(), data: { language: 'ita', photo: 'a', sentence: 0 } },
    { at: new Date(now).toISOString(), data: { language: 'vie', photo: 'b', sentence: 0 } },
    { at: 'not a date', data: { language: 'ita', photo: 'c', sentence: 0 } },
  ];
  assert.deepEqual([...lastRead(entries, 'ita')], [['a/1', now - DAY], ['a/0', now - 2 * DAY]]);
});

test('sentenceHint sums struggle over distinct words', () => {
  assert.equal(sentenceHint(sentences[0], new Map([['cane', 0.5], ['nero', 0.25]])), 0.75);
});

test('always changes photo, and offers a recently seen photo’s unread sentence', () => {
  // a/0 read yesterday, but a/1 was not: photo a stays available.
  const read = new Map([['a/0', now - DAY], ['c/0', now - DAY]]);
  const picks = new Set([0, 0.3, 0.6, 0.99].map(roll =>
    JSON.stringify(pickSentence(photos, read, none, { now, current: 'b', random: () => roll }))));
  assert.deepEqual([...picks], [JSON.stringify({ photo: 'a', step: 1 })]);
});

test('weights fresh sentences by 1 + hint', () => {
  // Candidates off photo c: a/0, a/1, b/0 with weights 1, 4, 1.
  const hint = (/** @type {number} */ index) => (index === 2 ? 3 : 0);
  const pick = (/** @type {number} */ roll) => pickSentence(photos, new Map(), hint, { now, current: 'c', random: () => roll });
  assert.deepEqual(pick(0.1), { photo: 'a', step: 0 });
  assert.deepEqual(pick(0.2), { photo: 'a', step: 1 });
  assert.deepEqual(pick(0.8), { photo: 'a', step: 1 });
  assert.deepEqual(pick(0.9), { photo: 'b', step: 0 });
});

test('falls back to the least recently read sentence off the current photo', () => {
  const read = new Map([['a/0', now - DAY], ['a/1', now - 4 * DAY], ['b/0', now - 3 * DAY], ['c/0', now - 2 * DAY]]);
  assert.deepEqual(pickSentence(photos, read, none, { now, current: 'a' }), { photo: 'b', step: 0 });
  assert.ok(RECENT_DAYS > 4);
  const single = byPhoto([sentences[1]]);
  assert.deepEqual(pickSentence(single, new Map(), none, { now, current: 'b' }), { photo: 'b', step: 0 });
  assert.equal(pickSentence(new Map(), read, none, { now }), undefined);
});
