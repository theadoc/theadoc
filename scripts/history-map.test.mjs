import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { parse } from 'yaml';
import {
  align, closedDashes, distanceKm, labelPoint, pointInRing, prepare, resample, ringAt, ringIoU, RING_POINTS, smooth,
  SPLIT_YEARS, toleranceScore, visibleAt,
} from '../src/views/history-map/geometry.mjs';
import { nearestTo, placeCallout, towards } from '../src/views/history-map/callout.mjs';
import { CORE_MAX, normalizeLesson } from '../src/views/history-map/lesson.mjs';
import { identityKey, lessonItems, nextItem, replay, stopActivity, whenKey } from '../src/views/history-map/scheduler.mjs';

const raw = parse(await readFile(new URL('../src/datasets/mongol-empire/lesson.yml', import.meta.url), 'utf8'));
const lesson = normalizeLesson(raw);

test('the Mongol lesson normalizes, and every entity cites a pinned source', () => {
  assert.equal(lesson.stops.length, 12);
  for (const entity of Object.values(lesson.entities)) assert.ok(entity.sources.length);
  for (const stop of lesson.stops) assert.ok(stop.core.length <= CORE_MAX && !stop.core.endsWith('.'), stop.title);
  for (const source of Object.values(lesson.sources)) {
    assert.match(source.primaryUrl, /^https:\/\/en\.wikipedia\.org\/w\/index\.php\?title=.+&oldid=\d+$/);
    assert.match(source.urls.archive, /^https:\/\/web\.archive\.org\//);
  }
});

test('every published lesson normalizes with cited, pinned sources', async () => {
  for (const id of ['hanse', 'history-of-computing']) {
    const other = normalizeLesson(parse(await readFile(new URL(`../src/datasets/${id}/lesson.yml`, import.meta.url), 'utf8')));
    assert.ok(other.stops.length >= 10, id);
    for (const source of Object.values(other.sources)) assert.match(source.primaryUrl, /&oldid=\d+$/, id);
  }
});

test('lesson authoring mistakes are rejected', () => {
  const broken = [
    [l => { l.entities['golden-horde'].tier = 'contested'; }, /contested and cannot be practised/],
    [l => { l.entities.karakorum.sources = ['missing']; }, /declared source/],
    [l => { l.entities.karakorum.sources = []; }, /declared source/],
    [l => { l.entities['campaign-europe'].path.push('golden-horde'); }, /neither \[lon, lat\] nor a point id/],
    [l => { l.entities.ilkhanate.practice.identify.distractors = ['karakorum']; }, /same shape/],
    [l => { l.entities['mongol-empire'].practice.when.years = [1300]; }, /inside its span/],
    [l => { l.entities.karakorum.practice = { locate: {}, identify: { distractors: ['sarai'] } }; }, /should be practised too/],
    [l => { l.stops[0].focus = ['golden-horde']; }, /outside its span/],
    [l => { l.stops.reverse(); }, /forward in time/],
    [l => { l.entities.sarai.at = [200, 10]; }, /needs at/],
    [l => { delete l.stops[0].core; }, /core line/],
    [l => { l.stops[0].core = 'Temüjin is proclaimed Genghis Khan.'; }, /core line/],
    [l => { l.stops[0].core = 'x'.repeat(CORE_MAX + 1); }, /core line/],
    [l => { l.stops[0].more = ' '; }, /empty more/],
  ];
  for (const [modify, error] of broken) {
    const copy = structuredClone(raw);
    modify(copy);
    assert.throws(() => normalizeLesson(copy), error);
  }
});

test('smooth curves pass through anchors and close', () => {
  const anchors = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const ring = smooth(anchors, true);
  for (const anchor of anchors) assert.ok(ring.some(point => point[0] === anchor[0] && point[1] === anchor[1]));
  assert.deepEqual(ring[0], ring.at(-1));
  const even = resample(ring, 32, true);
  assert.equal(even.length, 32);
  assert.notDeepEqual(even[0], even.at(-1));
});

test('alignment keeps morphs from twisting, and frames interpolate', () => {
  const square = resample(smooth([[0, 0], [10, 0], [10, 10], [0, 10]], true), RING_POINTS, true);
  const rotated = [...square.slice(40), ...square.slice(0, 40)].reverse();
  const aligned = align(rotated, square);
  const cost = aligned.reduce((sum, p, i) => sum + Math.hypot(p[0] - square[i][0], p[1] - square[i][1]), 0);
  assert.ok(cost < 1e-6);
  const big = square.map(([x, y]) => [x * 2, y * 2]);
  const middle = ringAt([[1200, square], [1300, big]], 1250);
  assert.deepEqual(middle[5], [square[5][0] * 1.5, square[5][1] * 1.5]);
  assert.deepEqual(ringAt([[1200, square], [1300, big]], 1100), square);
});

test('khanates start as the empire and settle into their own shapes', () => {
  const shapes = prepare(lesson.entities);
  const empire = shapes.get('mongol-empire');
  const horde = shapes.get('golden-horde');
  assert.ok(!visibleAt(empire, 1260) && visibleAt(empire, 1259.9));
  assert.ok(visibleAt(horde, 1260));
  const atSplit = ringAt(horde.frames, 1260);
  assert.ok(ringIoU(atSplit, ringAt(empire.frames, 1260)) > 0.95);
  const settled = ringAt(horde.frames, 1260 + SPLIT_YEARS);
  assert.ok(ringIoU(settled, ringAt(empire.frames, 1260)) < 0.5);
});

test('labels sit inside concave shapes, dashes fit closed paths, distances are sane', () => {
  const crescent = [[0, 0], [10, 0], [10, 2], [2, 2], [2, 8], [10, 8], [10, 10], [0, 10]];
  assert.ok(pointInRing(labelPoint(crescent), crescent));
  for (const length of [3, 40, 517.3]) {
    const [dash, gap] = closedDashes(length);
    const count = length / (dash + gap);
    assert.ok(Math.abs(count - Math.round(count)) < 1e-9 && count >= 4);
  }
  const genevaRome = distanceKm([6.14, 46.2], [12.5, 41.9]);
  assert.ok(genevaRome > 650 && genevaRome < 750);
  assert.equal(toleranceScore(10, 10), 0.5);
  assert.equal(ringIoU(crescent, crescent), 1);
});

test('practice schedules explored facts, recognition first', () => {
  const items = lessonItems('mongol-empire', lesson);
  assert.ok(items.some(item => item.type === 'when' && item.fact === whenKey('mongol-empire', 'mongol-empire', 1227)));
  const ids = new Map(items.map(item => [`key:app:${item.fact}`, item.fact]));
  const event = (type, activity, fact, extra = {}) => ({
    kind: 'learning-event', id: crypto.randomUUID(), type, occurredAtMs: Date.now() - 1000,
    origin: { app: 'app', activity }, targets: [{ kind: 'fact', id: `key:app:${fact}` }], ...extra,
  });
  const horde = identityKey('mongol-empire', 'golden-horde');
  const empty = replay([], 'mongol-empire', ids);
  assert.equal(nextItem(items, empty, { exploredOnly: true }), undefined);
  const explored = replay([event('engagement', stopActivity('mongol-empire', 7), horde)], 'mongol-empire', ids);
  assert.deepEqual([...explored.explored], [horde]);
  for (let i = 0; i < 20; i++) {
    const item = nextItem(items, explored, { exploredOnly: true });
    assert.equal(item.entity, 'golden-horde');
    assert.ok(['identify', 'locate'].includes(item.type));
  }
  const practised = replay([
    event('engagement', stopActivity('mongol-empire', 7), horde),
    event('attempt', 'history-map/mongol-empire/identify', horde, { score: 1 }),
  ], 'mongol-empire', ids);
  assert.ok(practised.facts.has(horde));
  assert.ok(practised.instances.has('identify/golden-horde/'));
  const other = nextItem(items, practised, { exploredOnly: false, last: { entity: 'golden-horde' } });
  assert.notEqual(other.entity, 'golden-horde');
});

test('callouts sit beside their anchor, inside the bounds and off the panel', () => {
  const bounds = { left: 0, top: 0, right: 800, bottom: 600 };
  const free = placeCallout({ anchor: [400, 300], w: 200, h: 50, bounds });
  assert.ok(free.y + 50 <= 300 && free.x >= 400, 'prefers above and to the right');
  assert.deepEqual(free.edge, [free.x, free.y + 50]);
  const corner = placeCallout({ anchor: [790, 10], w: 200, h: 50, bounds });
  assert.ok(corner.x + 200 <= 800 && corner.y >= 0 && corner.y > 10, 'flips below and left near the corner');
  const panel = { left: 0, top: 200, right: 420, bottom: 600 };
  const beside = placeCallout({ anchor: [300, 400], w: 200, h: 50, bounds, avoid: [panel] });
  const box = { left: beside.x, right: beside.x + 200, top: beside.y, bottom: beside.y + 50 };
  assert.ok(box.left >= panel.right || box.bottom <= panel.top, 'keeps off the panel');
  assert.deepEqual(towards([0, 0], [10, 0], 4), [4, 0]);
  assert.deepEqual(towards([0, 0], [3, 0], 12), [3, 0]);
});

test('leaders end on the point nearest the callout box', () => {
  const box = { left: 100, top: 100, right: 200, bottom: 150 };
  assert.deepEqual(nearestTo([[0, 0], [210, 120], [150, 300]], box), [210, 120]);
  assert.equal(nearestTo([], box), undefined);
});

test('callouts placed around a shape keep off it', () => {
  const around = { left: 300, top: 250, right: 500, bottom: 350 };
  const { x, y } = placeCallout({ anchor: [400, 300], around, w: 150, h: 40, bounds: { left: 0, top: 0, right: 800, bottom: 600 }, prefer: [around] });
  assert.ok(y + 40 <= around.top || y >= around.bottom || x >= around.right || x + 150 <= around.left);
});
