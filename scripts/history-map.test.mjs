import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { parse } from 'yaml';
import {
  align, closedDashes, collapsed, frechetKm, HOLE_POINTS, labelPoint, liveShape, pointInRing, pointInRings, prepare,
  regionScore, resample, ringAt, ringIoU, RING_POINTS, routeScore, shapeAt, shapeFrames, shapeLabelPoint, simplify,
  smooth, SPLIT_YEARS, toleranceScore, visibleAt,
} from '../src/views/history-map/geometry.mjs';
import { distanceKm } from 'theadoc/globe';
import { nearestTo, placeCallout, towards } from '../src/views/history-map/callout.mjs';
import { CORE_MAX, normalizeLesson } from '../src/views/history-map/lesson.mjs';
import { buildRound, placeMode, replay, ROUND, storyFact, whatOptions, whenFact } from '../src/views/history-map/practice.mjs';
import { stagedScore, stagesFor } from '../src/views/history-map/staged-year.mjs';
import { layoutPins, nearestPin } from '../src/views/history-map/pins.mjs';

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

const stories = {};
for (const id of ['mongol-empire', 'mongol-empire-expert', 'hanse', 'history-of-computing', 'india-colonial', 'viet-nam']) {
  stories[id] = normalizeLesson(parse(await readFile(new URL(`../src/datasets/${id}/lesson.yml`, import.meta.url), 'utf8')));
}

test('every published story normalizes with cited, pinned sources and full exercise material', () => {
  for (const [id, story] of Object.entries(stories)) {
    assert.ok(story.stops.length >= 10, id);
    // Wikipedia sources are pinned to a revision; others, such as scholarly
    // works for contested figures, point to a DOI or a stable catalogue record.
    for (const source of Object.values(story.sources)) {
      assert.match(source.primaryUrl, /&oldid=\d+$|^https:\/\/(doi\.org\/10\.|openlibrary\.org\/)/, `${id}: ${source.name}`);
      if (!source.primaryUrl.includes('wikipedia.org')) assert.doesNotMatch(source.name, /^Wikipedia/, id);
    }
    for (const stop of story.stops) {
      assert.ok(stop.icon && story.icons[stop.icon], `${id}/${stop.id} has an icon`);
      assert.ok(stop.ask.what, `${id}/${stop.id} asks what happened`);
    }
    for (const stop of story.stops) {
      for (const position of stop.debate?.positions ?? []) assert.ok(position.sources.length, `${id}/${stop.id} attributes each position`);
    }
    const modes = new Set(story.stops.map(stop => placeMode(stop, story.entities)).filter(Boolean));
    assert.deepEqual([...modes].sort(), ['point', 'region', 'route'], `${id} offers every place mode`);
  }
});

test('lesson authoring mistakes are rejected', () => {
  const broken = [
    [l => { l.entities['golden-horde'].practice = { locate: {} }; }, /old entity practice/],
    [l => { l.entities['golden-horde'].tier = 'contested'; }, /contested golden-horde/],
    [l => { delete l.stops[0].id; }, /kebab-case id/],
    [l => { l.stops[1].id = l.stops[0].id; }, /stop ids must be unique/],
    [l => { l.stops[0].icon = 'missing'; }, /unknown icon/],
    [l => { l.icons.tent.paths = ['M3 20H40']; }, /icon tent needs paths/],
    [l => { l.icons.tent.fill = '#000'; }, /icon tent needs paths/],
    [l => { l.icons.tent.paths = ['<circle r="3"/>']; }, /icon tent needs paths/],
    [l => { l.stops[0].precision = 'week'; }, /precision/],
    [l => { l.stops[0].ask.what.distractors = ['A', 'B']; }, /what distractors/],
    [l => { l.stops[0].ask.what.distractors = ['A', 'B', 'C.']; }, /what distractors/],
    [l => { l.stops[0].ask.what.distractors = ['A', 'B', l.stops[0].core]; }, /what distractors/],
    [l => { l.stops[0].ask.place = { target: 'golden-horde' }; }, /outside its span/],
    [l => { l.stops[0].ask.when = {}; }, /unknown exercise/],
    [l => { l.entities.karakorum.sources = ['missing']; }, /declared source/],
    [l => { l.entities.karakorum.sources = []; }, /declared source/],
    [l => { l.entities['campaign-europe'].path.push('golden-horde'); }, /neither \[lon, lat\] nor a point id/],
    [l => { l.stops[0].focus = ['golden-horde']; }, /outside its span/],
    [l => { l.stops.reverse(); }, /forward in time/],
    [l => { l.entities.sarai.at = [200, 10]; }, /needs at/],
    [l => { delete l.stops[0].core; }, /core line/],
    [l => { l.stops[0].core = 'Temüjin is proclaimed Genghis Khan.'; }, /core line/],
    [l => { l.stops[0].core = 'x'.repeat(CORE_MAX + 1); }, /core line/],
    [l => { l.stops[0].more = ' '; }, /empty more/],
    [l => { l.stops[0].debate = { question: 'Why?', positions: [{ view: 'A', sources: ['mongol-empire'] }] }; }, /debate/],
    [l => { l.stops[0].debate = { question: 'Why?', positions: [{ view: 'A', sources: ['mongol-empire'] }, { view: 'B', sources: [] }] }; }, /debate/],
    [l => { l.sources.pow = { work: { author: 'Pow', year: 2017, title: 'T' } }; }, /exactly one of doi or openlibrary/],
    [l => { l.sources.pow = { work: { author: 'Pow', year: 2017, title: 'T', doi: 'x' } }; }, /invalid doi/],
    [l => { l.sources.pow = { name: 'Pow', work: { author: 'Pow', year: 2017, title: 'T', doi: '10.1000/x' } }; }, /derives its name/],
  ];
  for (const [modify, error] of broken) {
    const copy = structuredClone(raw);
    modify(copy);
    assert.throws(() => normalizeLesson(copy), error);
  }
});

test('scholarly works and debates normalize, and stories citing works keep a claim ledger', async () => {
  const copy = structuredClone(raw);
  copy.sources.pow = { work: { author: 'Pow', year: 2017, title: 'Deus Mongolorum', in: 'Some Journal', doi: '10.1000/xyz' } };
  copy.sources.book = { work: { author: 'Jackson', year: 2005, title: 'The Mongols and the West', openlibrary: 'OL1M' } };
  copy.stops[3].debate = { question: 'Why did they withdraw?', positions: [{ view: 'A', sources: ['pow'] }, { view: 'B', sources: ['book', 'europe'] }] };
  const story = normalizeLesson(copy);
  assert.deepEqual(story.sources.pow, { name: 'Pow (2017), Deus Mongolorum, Some Journal', short: 'Pow 2017', primaryUrl: 'https://doi.org/10.1000/xyz', scholarly: true });
  assert.equal(story.sources.book.primaryUrl, 'https://openlibrary.org/books/OL1M');
  assert.equal(story.stops[3].debate.positions[1].sources[0], 'book');
  for (const [id, published] of Object.entries(stories)) {
    const works = Object.keys(published.sources).filter(key => published.sources[key].scholarly);
    if (!works.length) continue;
    const ledger = await readFile(new URL(`../src/datasets/${id}/sources.md`, import.meta.url), 'utf8');
    for (const key of works) assert.ok(ledger.includes(`*${key}*`), `${id}: the claim ledger quotes ${key}`);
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
  const outer = (shape, at) => shapeAt(shape.frames, at)[0][0];
  assert.ok(ringIoU(outer(horde, 1260), outer(empire, 1260)) > 0.95);
  assert.ok(ringIoU(outer(horde, 1260 + SPLIT_YEARS), outer(empire, 1260)) < 0.5);
});

test('polygon keyframes take named parts with holes, and old rings still read as one part', () => {
  const base = structuredClone(raw);
  for (const stop of base.stops) if (stop.ask?.place?.target === 'golden-horde') delete stop.ask.place;
  const square = [[60, 40], [80, 40], [80, 55], [60, 55]];
  const lake = [[68, 46], [72, 46], [72, 49], [68, 49]];
  base.entities['golden-horde'].keyframes = {
    1260: square,
    1300: { main: { outer: square, holes: { lake } }, island: [[90, 40], [95, 40], [95, 44]] },
  };
  const normalized = normalizeLesson(base);
  assert.deepEqual(normalized.entities['golden-horde'].keyframes[0][1], { main: { outer: square } });
  assert.deepEqual(Object.keys(normalized.entities['golden-horde'].keyframes[1][1]), ['main', 'island']);

  const broken = [
    [{ main: { outer: square, holes: { lake: [[0, 0], [1, 0], [1, 1]] } } }, /must lie inside its part/],
    [{ main: { outer: square, holes: [lake] } }, /named holes/],
    [{ Main: square }, /invalid part name/],
    [{ main: { outer: square, extra: 1 } }, /only outer and holes/],
    [{ main: [[0, 0], [1, 1]] }, /at least three/],
    [{}, /ring of anchors or named parts/],
  ];
  for (const [frame, error] of broken) {
    const copy = structuredClone(raw);
    copy.entities['golden-horde'].keyframes = { 1260: frame };
    assert.throws(() => normalizeLesson(copy), error);
  }
  const multi = structuredClone(raw);
  multi.entities['golden-horde'].keyframes[1300] = { a: square, b: [[90, 40], [95, 40], [95, 44]] };
  const stop = multi.stops.findIndex(item => item.time >= 1260 && item.time <= 1370);
  multi.stops[stop].ask.place = { target: 'golden-horde' };
  assert.throws(() => normalizeLesson(multi), /several parts/);
});

test('parts and holes missing from a keyframe grow from and shrink to a point', () => {
  const square = [[0, 0], [20, 0], [20, 20], [0, 20]];
  const hole = [[8, 8], [12, 8], [12, 12], [8, 12]];
  const island = [[30, 0], [36, 0], [36, 6], [30, 6]];
  const { layout, frames } = shapeFrames([
    [1900, { main: { outer: square } }],
    [1950, { main: { outer: square, holes: { hole } }, island: { outer: island } }],
    [2000, { main: { outer: square } }],
  ]);
  assert.deepEqual(layout, [{ name: 'main', holes: ['hole'] }, { name: 'island', holes: [] }]);
  for (const [, shape] of frames) {
    assert.equal(shape.length, 2);
    assert.equal(shape[0].length, 2);
    assert.equal(shape[0][0].length, RING_POINTS);
    assert.equal(shape[0][1].length, HOLE_POINTS);
  }
  const start = shapeAt(frames, 1900);
  assert.ok(collapsed(start[0][1]) && collapsed(start[1][0]));
  assert.equal(liveShape(start).length, 1);
  assert.equal(liveShape(start)[0].length, 1);
  const middle = liveShape(shapeAt(frames, 1950));
  assert.equal(middle.length, 2);
  assert.ok(!pointInRings([10, 10], middle.flat()), 'the hole is outside');
  assert.ok(pointInRings([3, 3], middle.flat()) && pointInRings([33, 3], middle.flat()));
  // Halfway, the island is a smaller copy around its own centre.
  const growing = shapeAt(frames, 1925)[1][0];
  const xs = growing.map(p => p[0]);
  assert.ok(Math.max(...xs) - Math.min(...xs) > 2 && Math.max(...xs) - Math.min(...xs) < 4);
  assert.ok(collapsed(shapeAt(frames, 2000)[1][0]));

  const label = shapeLabelPoint(middle);
  assert.ok(pointInRings(label, middle[0]), 'the label sits in the largest part, off the hole');
  const ring = resample(smooth(square, true), 64, true);
  const lake = resample(smooth(hole, true), 32, true);
  assert.ok(regionScore(ring, [ring, lake]).iou < 1 && regionScore(ring, [ring, lake]).coverage === 1);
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

/** @param {{ score?: -2 | -1 | 1 | 2 } & Record<string, unknown>} fields */
const event = ({ score, ...data }, at = Date.now() - 1000) => ({
  kind: 'learningEvent', id: crypto.randomUUID(), at, about: [{ ref: 'topic:history' }], source: 'theadoc/history-map',
  data: { lesson: 'mongol-empire', ...data }, ...(score === undefined ? {} : { score }),
});
const seeded = (seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647);

test('a round is always five exercises in order, from seen stops first', () => {
  const { stops, entities } = lesson;
  const seen = ['genghis-khan', 'khwarazm', 'genghis-dies', 'into-europe', 'baghdad'];
  const progress = replay(seen.map(id => event({ stops: [id] })), 'mongol-empire');
  assert.deepEqual([...progress.seen.keys()], seen);
  for (let i = 1; i <= 20; i++) {
    const round = buildRound({ story: 'mongol-empire', stops, entities, progress, random: seeded(i) });
    assert.deepEqual(round.map(exercise => exercise.kind), [...ROUND]);
    const order = /** @type {any} */ (round[0]);
    assert.equal(new Set(order.stops).size, 3);
    assert.ok(order.stops.every(id => seen.includes(id)), 'order uses seen stops');
    const singles = round.slice(1).map(exercise => /** @type {any} */ (exercise).stop);
    assert.ok(singles.slice(0, 3).every(id => seen.includes(id)), 'what and year use seen stops');
    assert.equal(new Set([...order.stops, ...singles.slice(0, 2)]).size, 5, 'order and what use distinct stops');
    const place = /** @type {any} */ (round[4]);
    assert.equal(place.mode, placeMode(stops.find(stop => stop.id === place.stop), entities));
  }
});

test('rounds prefer stops seen since the last practice and exercises never done', () => {
  const { stops, entities } = lesson;
  const since = Date.now() - 5000;
  const progress = replay([
    ...['genghis-khan', 'khwarazm', 'genghis-dies'].map(id => event({ stops: [id] }, since - 60_000)),
    ...['into-europe', 'baghdad', 'height'].map(id => event({ stops: [id] }, since + 1000)),
    event({ stops: ['into-europe'], score: 1, exercise: 'what' }, since + 2000),
  ], 'mongol-empire');
  assert.ok(progress.facts.has(storyFact('mongol-empire', 'into-europe')));
  assert.ok(progress.instances.has('what/into-europe'));
  for (let i = 1; i <= 20; i++) {
    const round = buildRound({ story: 'mongol-empire', stops, entities, progress, since, random: seeded(i) });
    assert.deepEqual([.../** @type {any} */ (round[0]).stops].sort(), ['baghdad', 'height', 'into-europe']);
    const what = round.slice(1, 3).map(exercise => /** @type {any} */ (exercise).stop);
    assert.ok(!what.includes('into-europe') || what.every(id => ['baghdad', 'height', 'into-europe'].includes(id)));
  }
  assert.equal(whenFact('s', 'x'), 'history-map/s/x/when');
  const options = whatOptions(lesson.stops[0], seeded(3));
  assert.equal(options.length, 4);
  assert.ok(options.includes(lesson.stops[0].core));
});

test('the staged year adapts to the story span and the date precision', () => {
  const labels = stages => stages.map(stage => stage.blocks.map(block => block.label));
  const centuries = stagesFor([1312, 1709], 1450);
  assert.deepEqual(labels(centuries)[0], ['14th c.', '15th c.', '16th c.', '17th c.', '18th c.']);
  assert.deepEqual(centuries.map(stage => stage.unit), [100, 10, 1]);
  assert.deepEqual(stagesFor([1930, 2000], 1969).map(stage => stage.unit), [10, 1]);
  assert.deepEqual(stagesFor([1990, 1999], 1995).map(stage => stage.unit), [1]);
  assert.equal(stagesFor([-3000, 1500], -500)[0].unit, 1000);
  assert.deepEqual(stagesFor([1140, 1680], 1356, 'century').map(stage => stage.unit), [100]);
  assert.deepEqual(stagesFor([1140, 1680], 1356, 'decade').map(stage => stage.unit), [100, 10]);
  // Blocks are clipped to the story: the 1180s start at 1180.
  assert.equal(stagesFor([1180, 1370], 1185)[1].blocks[0].from, 1180);
  assert.equal(stagedScore(centuries, [0, 0, 0]), 1);
  assert.ok(stagedScore(centuries, [4, 0, 0]) < 0.7);
});

test('timeline pins keep apart in two lanes and cluster when crowded', () => {
  const years = lesson.stops.map(stop => stop.time);
  const anchors = years.map(year => (year - 1180) / 190 * 400);
  const pins = layoutPins(anchors, { width: 400, size: 24 });
  assert.equal(pins.reduce((sum, pin) => sum + pin.stops.length, 0), years.length);
  for (const lane of ['above', 'below']) {
    const xs = pins.filter(pin => pin.lane === lane).map(pin => pin.x);
    for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= 27 - 1e-9, 'no overlap');
    assert.ok(xs.every(x => x >= 12 && x <= 388), 'inside the track');
  }
  assert.ok(pins.every(pin => pin.stops.length === 1), 'room for every pin');
  const crowded = layoutPins(anchors, { width: 120, size: 24 });
  assert.ok(crowded.some(pin => pin.stops.length > 1), 'clusters when crowded');
  assert.equal(crowded.reduce((sum, pin) => sum + pin.stops.length, 0), years.length);
  const above = pins.filter(pin => pin.lane === 'above');
  assert.equal(nearestPin(pins, above[1].x + 5, 'above'), above[1]);
});

test('sketches score by overlap for regions and by Fréchet distance for routes', () => {
  const route = [[0, 50], [10, 50], [20, 52]];
  assert.equal(frechetKm(route, route), 0);
  assert.ok(routeScore(route, route).score > 0.99);
  assert.ok(routeScore([...route].reverse(), route).score > 0.99, 'undirected routes may be drawn backwards');
  assert.equal(routeScore([...route].reverse(), route, true).score, 0);
  assert.ok(routeScore(route.map(([x, y]) => [x, y + 3]), route).score < 0.5);
  const square = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.equal(regionScore(square, [square]).score, 1);
  const shifted = regionScore(square.map(([x, y]) => [x + 5, y]), [square]);
  assert.ok(shifted.iou > 0.3 && shifted.iou < 0.4 && Math.abs(shifted.coverage - 0.5) < 0.05);
  assert.deepEqual(simplify([[0, 0], [1, 0.001], [2, 0], [3, 5]], 0.01), [[0, 0], [2, 0], [3, 5]]);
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

test('a daily asks five places or sketches across stories, the same for everyone', async () => {
  const { dailyRound, dailyStories, DAILY_SIZE } = await import('../src/views/history-map/practice.mjs');
  const { seeded } = await import('theadoc/daily');
  const build = (/** @type {string} */ key) => {
    const random = seeded(key);
    const picked = dailyStories(Object.keys(stories), random);
    return dailyRound({ stories: picked.map(id => ({ id, stops: stories[id].stops, entities: stories[id].entities })), random });
  };
  const round = build('history-map/2026-12-08');
  assert.deepEqual(build('history-map/2026-12-08'), round);
  assert.equal(round.length, DAILY_SIZE);
  assert.equal(new Set(round.map(exercise => `${exercise.story}/${exercise.stop}`)).size, DAILY_SIZE);
  assert.equal(new Set(round.map(exercise => exercise.story)).size, Math.min(DAILY_SIZE, Object.keys(stories).length));
  for (const exercise of round) {
    const stop = stories[exercise.story].stops.find(s => s.id === exercise.stop);
    assert.ok(stop, `${exercise.stop} in ${exercise.story}`);
    assert.equal(exercise.kind, 'place');
    assert.equal(exercise.mode, placeMode(stop, stories[exercise.story].entities));
  }
  const days = ['2026-12-09', '2026-12-10', '2026-12-11'].map(day => JSON.stringify(build(`history-map/${day}`)));
  assert.ok(days.some(day => day !== JSON.stringify(round)));
});
