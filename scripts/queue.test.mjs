import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickQueue } from '../src/shared/queue-core.mjs';

const notes = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => ({ id }));
const seeded = (seed = 1) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

test('queue: picks three distinct notes', () => {
  const picked = pickQueue(notes, { random: seeded() });
  assert.equal(picked.length, 3);
  assert.equal(new Set(picked.map(note => note.id)).size, 3);
});

test('queue: leaves out notes tagged no-queue', () => {
  const picked = pickQueue([{ id: 'a', tags: ['no-queue'] }, { id: 'b', tags: ['x'] }], { random: seeded() });
  assert.deepEqual(picked.map(note => note.id), ['b']);
});

test('queue: keeps the shown notes that are still eligible', () => {
  const picked = pickQueue([...notes.slice(1), { id: 'a', tags: ['no-queue'] }], { keep: ['a', 'c', 'e'], random: seeded() });
  assert.deepEqual(picked.slice(0, 2).map(note => note.id), ['c', 'e']);
  assert.equal(picked.length, 3);
});

test('queue: Next shows other notes whenever enough exist', () => {
  for (let seed = 1; seed < 50; seed++) {
    const picked = pickQueue(notes, { avoid: new Set(['a', 'b', 'c']), random: seeded(seed) });
    assert.deepEqual(picked.map(note => note.id).sort(), ['d', 'e', 'f']);
  }
  const few = pickQueue(notes.slice(0, 4), { avoid: new Set(['a', 'b', 'c']), random: seeded() });
  assert.ok(few.some(note => note.id === 'd'));
});
