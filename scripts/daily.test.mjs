import assert from 'node:assert/strict';
import { test } from 'node:test';
import { playedDaily, seeded, today } from 'theadoc/daily';

test('seeded generators repeat for a key and differ between keys', () => {
  const draw = (/** @type {string} */ key) => { const random = seeded(key); return Array.from({ length: 5 }, random); };
  assert.deepEqual(draw('city-map/world-cities/2026-12-08'), draw('city-map/world-cities/2026-12-08'));
  assert.notDeepEqual(draw('city-map/world-cities/2026-12-08'), draw('city-map/world-cities/2026-12-09'));
  for (const value of draw('x')) assert.ok(value >= 0 && value < 1);
});

test('daily numbers count calendar days from launch', () => {
  assert.equal(today(new Date(2026, 11, 8, 0, 5)).number, 1);
  assert.equal(today(new Date(2026, 11, 8, 23, 55)).number, 1);
  assert.equal(today(new Date(2026, 11, 9, 0, 5)).number, 2);
  assert.equal(today(new Date(2026, 11, 8)).key, '2026-12-08');
  // Across daylight saving changes (Europe: late March and October) days stay whole.
  assert.equal(today(new Date(2027, 2, 29, 0, 30)).number - today(new Date(2027, 2, 27, 23, 30)).number, 2);
  assert.equal(today(new Date(2027, 9, 31, 23, 30)).number - today(new Date(2027, 9, 30, 0, 30)).number, 1);
});

test('playedDaily finds the summary entry of a day', () => {
  const entries = [
    { data: { city: 'a', km: 3, daily: 4 } },
    { data: { daily: { number: 4, score: 10, max: 20, seconds: 30, cells: '🟩' } } },
    { data: { daily: { number: 5, score: 1, max: 20, seconds: 30, cells: '🟥' } } },
  ];
  assert.equal(playedDaily(entries, 4)?.score, 10);
  assert.equal(playedDaily(entries, 6), undefined);
});
