import assert from 'node:assert/strict';
import test from 'node:test';
import { queue, schedule } from '../src/lib/srs/cards.mjs';

const day = 86_400_000;
const t0 = Date.UTC(2026, 11, 1);
/** @param {string} id @param {string} card @param {any} score @param {number} at */
const ev = (id, card, score, at) => ({ kind: 'learningEvent', id, at, about: [{ ref: `card:${card}` }], score, source: 'j2/cards' });

test('replays in at order, whatever order the events come in', () => {
  const ids = new Set(['a']);
  const events = [ev('2', 'a', 1, t0 + day), ev('1', 'a', -2, t0)];
  const s1 = schedule(events, ids);
  const s2 = schedule([...events].reverse(), ids);
  assert.equal(s1.get('a').due.getTime(), s2.get('a').due.getTime());
  assert.equal(s1.get('a').reps, 2);
});

test('skips unscored events, events of deleted cards and events about other things', () => {
  const other = { ...ev('3', 'a', 1, t0), about: [{ ref: 'vie-word:xin chào' }] };
  const s = schedule([ev('1', 'a', undefined, t0), ev('2', 'gone', 1, t0), other], new Set(['a']));
  assert.equal(s.size, 0);
});

test('queues due cards before new ones and leaves out suspended and other decks', () => {
  const cards = [
    { id: 'n2', tags: ['x'] }, { id: 'n1', tags: ['x'] }, { id: 'd', tags: ['x'] },
    { id: 'later', tags: ['x'] }, { id: 's', suspended: true, tags: ['x'] }, { id: 'other', tags: ['y'] },
  ];
  const ids = new Set(cards.map(card => card.id));
  const s = schedule([ev('1', 'd', -2, t0), ev('2', 'later', 2, t0)], ids);
  const { due, fresh } = queue(cards, s, new Date(t0 + day), 'x');
  assert.deepEqual(due.map(card => card.id), ['d']);
  assert.deepEqual(fresh.map(card => card.id), ['n1', 'n2']);
  assert.equal(queue(cards, s, new Date(t0 + day)).fresh.some(card => card.id === 'other'), true);
});
