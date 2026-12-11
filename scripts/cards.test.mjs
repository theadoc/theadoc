import assert from 'node:assert/strict';
import test from 'node:test';
import { EARLIEST, queue, schedule } from '../src/lib/srs/cards.mjs';

const day = 86_400_000;
const t0 = Date.UTC(2026, 11, 1);
const ev = (id, card, grade, at) => ({ view: 'cards', id, at, data: { card, grade } });

test('replays in at order, whatever order the events come in', () => {
  const ids = new Set(['a']);
  const events = [ev('2', 'a', 'good', t0 + day), ev('1', 'a', 'again', t0)];
  const s1 = schedule(events, ids);
  const s2 = schedule([...events].reverse(), ids);
  assert.equal(s1.get('a').due.getTime(), s2.get('a').due.getTime());
  assert.equal(s1.get('a').reps, 2);
});

test('skips events before 2025, for deleted cards, and with unknown grades', () => {
  const s = schedule([ev('1', 'a', 'good', EARLIEST - 1), ev('2', 'gone', 'good', t0), ev('3', 'a', 'meh', t0)], new Set(['a']));
  assert.equal(s.size, 0);
});

test('queues due cards before new ones and leaves out suspended and other decks', () => {
  const cards = [
    { id: 'n2', tags: ['x'] }, { id: 'n1', tags: ['x'] }, { id: 'd', tags: ['x'] },
    { id: 'later', tags: ['x'] }, { id: 's', suspended: true, tags: ['x'] }, { id: 'other', tags: ['y'] },
  ];
  const ids = new Set(cards.map(card => card.id));
  const s = schedule([ev('1', 'd', 'again', t0), ev('2', 'later', 'easy', t0)], ids);
  const { due, fresh } = queue(cards, s, new Date(t0 + day), 'x');
  assert.deepEqual(due.map(card => card.id), ['d']);
  assert.deepEqual(fresh.map(card => card.id), ['n1', 'n2']);
  assert.equal(queue(cards, s, new Date(t0 + day)).fresh.some(card => card.id === 'other'), true);
});
