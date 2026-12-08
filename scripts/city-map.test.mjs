import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createEmptyCard } from 'ts-fsrs';
import { isDue, rate, review } from '../src/lib/srs/index.mjs';
import { geoOrthographic } from 'd3';
import { angle, createBaseMap, distanceKm } from 'theadoc/globe';
import { meanPoint } from '../src/views/city-map/geometry.mjs';
import { anyOverlap, layoutLabels } from '../src/views/city-map/labels.mjs';
import { buildRound, MAX_SEEN, MIN_REVIEWS, replay, ROUND_SIZE, TIERS, tierMatch, VIEW_RADIUS } from '../src/views/city-map/round.mjs';
import { band, BANDS, formatKm, points } from '../src/views/city-map/scoring.mjs';

/** @type {import('../src/views/city-map/round.mjs').City[]} */
const cities = JSON.parse(await readFile(new URL('../src/datasets/world-cities/files/cities.json', import.meta.url), 'utf8'));
const byId = new Map(cities.map(city => [city.id, city]));

/** A small seeded generator (mulberry32). @param {number} seed */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOW = new Date('2026-12-01T12:00:00Z');
const DAY = 86400000;

/** Cards for the given ids: `due` ones were reviewed long ago, `resting` ones just now. */
function cardsFor({ due = /** @type {string[]} */ ([]), resting = /** @type {string[]} */ ([]) }) {
  /** @type {Map<string, import('ts-fsrs').Card>} */
  const cards = new Map();
  for (const id of due) rate(cards, id, new Date(NOW.getTime() - 60 * DAY), 'good');
  for (const id of resting) rate(cards, id, new Date(NOW.getTime() - 1000), 'easy');
  return cards;
}

/** @param {import('../src/views/city-map/round.mjs').Round} round @param {Map<string, any>} cards */
function check(round, cards) {
  assert.equal(round.ids.length, ROUND_SIZE);
  assert.equal(new Set(round.ids).size, ROUND_SIZE);
  const picked = round.ids.map(id => /** @type {any} */ (byId.get(id)));
  for (const city of picked) assert.ok(angle(round.center, [city.lon, city.lat]) <= VIEW_RADIUS * Math.PI / 180 + 1e-9, city.label);
  assert.equal(tierMatch(picked).length, TIERS.length, 'covers every tier');
  return { seen: picked.filter(city => cards.has(city.id)).length, due: picked.filter(city => isDue(cards.get(city.id), NOW)).length };
}

test('the dataset is ranked by population with unique labels', () => {
  assert.ok(cities.length > 1100);
  assert.equal(cities[0].name, 'Tokyo');
  cities.forEach((city, i) => assert.equal(city.rank, i + 1));
  assert.equal(new Set(cities.map(city => city.label)).size, cities.length);
  assert.equal(new Set(cities.map(city => city.id)).size, cities.length);
});

test('scoring: points fall with distance, bands and rounding', () => {
  assert.equal(points(0), 1000);
  assert.ok(points(100) > points(500) && points(500) > points(2000) && points(20000) >= 0);
  assert.equal(band(0).grade, 'easy');
  assert.equal(band(BANDS[0].km).grade, 'good');
  assert.equal(band(BANDS[1].km - 1).grade, 'good');
  assert.equal(band(BANDS[2].km).grade, 'again');
  assert.equal(formatKm(4), '<10 km');
  assert.equal(formatKm(454), '450 km');
  assert.equal(formatKm(1236), '1,240 km');
});

test('geometry: distances and the spherical mean', () => {
  assert.ok(Math.abs(distanceKm([2.35, 48.86], [-0.13, 51.51]) - 344) < 5);
  const [lon, lat] = meanPoint([[179, 0], [-179, 0]]);
  assert.ok(Math.abs(Math.abs(lon) - 180) < 1e-6 && Math.abs(lat) < 1e-6);
});

test('a first round is all new and covers the tiers, for many seeds', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const cards = new Map();
    const { seen } = check(buildRound({ cities, cards, now: NOW, random: seeded(seed) }), cards);
    assert.equal(seen, 0);
  }
});

test('many due cities: at most seven seen, at least three', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const random = seeded(seed);
    const due = cities.filter(() => random() < 0.15).map(city => city.id);
    const cards = cardsFor({ due });
    const { seen, due: picked } = check(buildRound({ cities, cards, now: NOW, random }), cards);
    assert.ok(seen <= MAX_SEEN, `seed ${seed}: ${seen} seen`);
    assert.ok(picked >= 3, `seed ${seed}: only ${picked} due`);
  }
});

test('few due cities: all of them come, the rest is new', () => {
  const due = ['Paris', 'Lagos'].map(name => /** @type {any} */ (cities.find(city => city.name === name)).id);
  const cards = cardsFor({ due });
  for (let seed = 1; seed <= 20; seed++) {
    const round = buildRound({ cities, cards, now: NOW, random: seeded(seed) });
    check(round, cards);
    assert.ok(due.some(id => round.ids.includes(id)), `seed ${seed}`);
  }
});

test('a learner who has only seen one side is drawn onto new ground, keeping a few reviews', () => {
  const paris = /** @type {any} */ (cities.find(city => city.name === 'Paris'));
  const near = cities.filter(city => angle([paris.lon, paris.lat], [city.lon, city.lat]) < 35 * Math.PI / 180);
  const cards = cardsFor({ due: near.slice(0, 15).map(city => city.id), resting: near.slice(15).map(city => city.id) });
  for (let seed = 1; seed <= 20; seed++) {
    const round = buildRound({ cities, cards, now: NOW, random: seeded(seed) });
    const { seen, due } = check(round, cards);
    assert.ok(due >= MIN_REVIEWS && seen <= MAX_SEEN, `seed ${seed}: ${due} due, ${seen} seen`);
    assert.ok(angle(round.center, [paris.lon, paris.lat]) > 30 * Math.PI / 180, `seed ${seed}: centre stays on Paris`);
  }
});

test('when every city has been seen and none is due, rounds still fill', () => {
  const cards = cardsFor({ resting: cities.map(city => city.id) });
  for (let seed = 1; seed <= 10; seed++) check(buildRound({ cities, cards, now: NOW, random: seeded(seed) }), cards);
});

test('replay grades by distance: a close placement is due later than a far one', () => {
  const at = Date.parse('2026-11-01T00:00:00Z');
  const cards = replay([
    { id: 'a', at, data: { city: 'near', km: 20, score: 0.98 } },
    { id: 'b', at, data: { city: 'mid', km: 150, score: 0.86 } },
    { id: 'c', at, data: { city: 'far', km: 3000, score: 0.05 } },
    { id: 'd', at, data: { round: { seconds: 40, points: 5000 } } },
  ]);
  assert.equal(cards.size, 3);
  const due = (/** @type {string} */ id) => /** @type {any} */ (cards.get(id)).due.getTime();
  assert.ok(due('near') > due('mid') && due('mid') > due('far'));
});

test('srs: rate good matches a passing review', () => {
  const date = new Date('2026-01-01T00:00:00Z');
  const a = new Map();
  const b = new Map();
  rate(a, 'x', date, 'good');
  review(b, 'x', date, 1);
  assert.deepEqual(a.get('x'), b.get('x'));
  assert.ok(createEmptyCard(date));
});

test('labels: spread-out crosshairs keep their preferred spot, crowded ones separate', () => {
  const bounds = { left: 0, top: 0, right: 800, bottom: 600 };
  const spread = [{ id: 'a', x: 100, y: 100, w: 60, h: 18 }, { id: 'b', x: 500, y: 400, w: 60, h: 18 }];
  const free = layoutLabels(spread, { bounds });
  assert.ok(!anyOverlap(free, spread));
  // Both take the first spot: upper right of the crosshair.
  for (const item of spread) {
    const { x, y } = /** @type {any} */ (free.get(item.id));
    assert.ok(x > item.x && y + item.h < item.y);
  }
  const crowded = Array.from({ length: 5 }, (_, i) => ({ id: `c${i}`, x: 400 + i * 6, y: 300 + (i % 2) * 5, w: 70, h: 18 }));
  const placed = layoutLabels(crowded, { bounds });
  assert.ok(!anyOverlap(placed, crowded));
  // Stable: laying out again from the result keeps every label in place.
  const again = layoutLabels(crowded, { bounds, previous: placed });
  for (const item of crowded) assert.deepEqual(again.get(item.id), placed.get(item.id));
});

test('labels stay inside the bounds near an edge', () => {
  const bounds = { left: 0, top: 0, right: 400, bottom: 300 };
  const items = [{ id: 'edge', x: 395, y: 5, w: 80, h: 18 }];
  const { x, y } = /** @type {any} */ (layoutLabels(items, { bounds }).get('edge'));
  assert.ok(x >= 0 && x + 80 <= 400 && y >= 0 && y + 18 <= 300);
});

test('base map skips redundant paints and refreshes when its inputs change', () => {
  let paints = 0;
  let redraws = 0;
  const previousDpr = Object.getOwnPropertyDescriptor(globalThis, 'devicePixelRatio');
  Object.defineProperty(globalThis, 'devicePixelRatio', { configurable: true, value: 1 });
  try {
    const ctx = {
      canvas: { width: 0, height: 0 },
      clearRect() { paints++; },
      setTransform() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {},
    };
    const projection = geoOrthographic();
    const map = createBaseMap(() => { redraws++; });
    const options = { width: 390, height: 500, moving: false, palette: { ocean: '#000' } };
    map.draw(ctx, projection, options);
    map.draw(ctx, projection, options);
    assert.equal(paints, 1);
    projection.rotate([10, 0]);
    map.draw(ctx, projection, options);
    map.draw(ctx, projection, { ...options, moving: true });
    assert.equal(paints, 3);
    map.invalidate();
    assert.equal(redraws, 1);
    map.draw(ctx, projection, { ...options, moving: true });
    assert.equal(paints, 4);
  } finally {
    if (previousDpr) Object.defineProperty(globalThis, 'devicePixelRatio', previousDpr);
    else delete globalThis.devicePixelRatio;
  }
});

test('a daily round is the same for everyone and ignores the learner', async () => {
  const { seeded: daily } = await import('theadoc/daily');
  const key = 'city-map/world-cities/2026-12-08';
  const fresh = buildRound({ cities, cards: new Map(), random: daily(key), size: 5 });
  const again = buildRound({ cities, cards: new Map(), random: daily(key), size: 5 });
  assert.deepEqual(again, fresh);
  assert.equal(fresh.ids.length, 5);
  assert.equal(new Set(fresh.ids).size, 5);
  assert.equal(tierMatch(fresh.ids.map(id => /** @type {any} */ (byId.get(id)))).length, TIERS.length);
  for (const id of fresh.ids) {
    const city = /** @type {any} */ (byId.get(id));
    assert.ok(angle(fresh.center, [city.lon, city.lat]) <= VIEW_RADIUS * Math.PI / 180 + 1e-9);
  }
  const other = buildRound({ cities, cards: new Map(), random: daily('city-map/world-cities/2026-12-09'), size: 5 });
  assert.notDeepEqual(other.ids, fresh.ids);
});
