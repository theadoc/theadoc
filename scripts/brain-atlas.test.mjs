import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import { test } from 'node:test';
import { parse } from 'yaml';
import { decodeMesh, partOf } from '../src/views/brain-atlas/atlas.mjs';
import { buildLesson, CORE_MAX } from '../src/views/brain-atlas/lesson.mjs';
import { createFollower, damp } from '../src/views/brain-atlas/callout.mjs';
import { addConfusion, indexAtlas, locationLine, makeQuestion, relation } from '../src/views/brain-atlas/questions.mjs';
import {
  attemptActivity, BATCH_SIZE, factKey, introActivity, ladderLevel, pickStep, replay,
} from '../src/views/brain-atlas/scheduler.mjs';
import { normalize } from './brain-facts.mjs';

const files = new URL('../src/datasets/brain-atlas/files/', import.meta.url);
const lessonDir = new URL('../src/datasets/brain-lessons/', import.meta.url);
const atlasData = JSON.parse(await readFile(new URL('regions.json', files), 'utf8'));
const sliceIndex = JSON.parse(await readFile(new URL('slices/index.json', files), 'utf8'));
const read = async name => parse(await readFile(new URL(name, lessonDir), 'utf8'));
const lesson = buildLesson({
  curriculum: await read('curriculum.yml'), glosses: await read('glosses.yml'), facts: await read('facts.yml'), core: await read('core.yml'),
  regions: atlasData.regions,
});
const atlas = indexAtlas(atlasData.regions, lesson.groups, lesson.glosses);
const ids = new Set(atlasData.regions.map(r => r.id));

/** Deterministic random numbers for repeatable questions. */
function seeded(seed = 1) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

const APP = 'example.thia.vizint';
const factIds = new Map(atlasData.regions.map(r => [`key:${APP}:${factKey(r.id)}`, r.id]));
let eventId = 0;
const event = (type, activity, region, at, score) => ({
  id: `e${eventId++}`, kind: 'learning-event', type, occurredAtMs: at, origin: { app: APP, activity },
  targets: [{ kind: 'fact', id: `key:${APP}:${factKey(region)}` }], ...(score === undefined ? {} : { score }),
});
const DAY = 86_400_000;

test('the atlas covers the agreed scope and stays within its size budget', async () => {
  const categories = new Set(atlasData.regions.map(r => r.category));
  assert.deepEqual([...categories].sort(), ['brainstem', 'cerebellum', 'cortex', 'deep_grey', 'diencephalon', 'tracts', 'ventricles', 'white_matter']);
  assert.ok(atlasData.regions.length >= 170, `${atlasData.regions.length} regions`);
  for (const r of atlasData.regions) assert.match(r.id, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  let total = 0;
  const walk = async dir => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
      if (entry.isDirectory()) await walk(url);
      else total += (await stat(url)).size;
    }
  };
  await walk(files);
  assert.ok(total < 6 * 1024 * 1024, `atlas is ${total} bytes`);
});

test('every region has geometry or members, two viewpoints and in-range mesh parts', async () => {
  const mesh = decodeMesh(new Uint8Array(await readFile(new URL('mesh.bin', files))));
  for (const r of atlasData.regions) {
    assert.equal(r.views.length, 2, r.id);
    for (const view of r.views) assert.ok(Math.abs(Math.hypot(...view.dir) - 1) < 1e-3, r.id);
    if (r.members) {
      for (const m of r.members) assert.ok(ids.has(m), `${r.id} member ${m}`);
      continue;
    }
    assert.ok(r.mesh.length >= 1, r.id);
    for (const range of r.mesh) {
      const part = partOf(mesh, range);
      assert.equal(part.indices.length % 3, 0);
      assert.ok(Math.max(...part.indices) < range.vn, r.id);
    }
  }
});

test('slice SVGs only name known regions, and most regions appear in a slice', async () => {
  let withSlices = 0;
  for (const r of atlasData.regions) if (Object.keys(r.slices).length) withSlices += 1;
  assert.ok(withSlices / atlasData.regions.length > 0.85, `${withSlices} of ${atlasData.regions.length} regions in slices`);
  for (const [axis, info] of Object.entries(sliceIndex.axes)) {
    assert.ok(info.slices.length > 20, axis);
    const text = await readFile(new URL(info.slices[Math.floor(info.slices.length / 2)].file, files), 'utf8');
    const names = [...text.matchAll(/data-region="([^"]+)"/g)].map(m => m[1]);
    assert.ok(names.length > 10, axis);
    for (const name of names) assert.ok(name === 'tissue' || ids.has(name), `${axis}: ${name}`);
    assert.doesNotMatch(text, /<script|on\w+=/i);
  }
});

test('the curriculum places every region once, composites before their parts', () => {
  const order = lesson.groups.flatMap(g => g.regions);
  assert.equal(order.length, ids.size);
  assert.equal(new Set(order).size, order.length);
  assert.equal(lesson.groups[0].id, 'landmarks');
  assert.ok(order.indexOf('thalamus') < order.indexOf('pulvinar'));
});

test('curriculum and fact mistakes are rejected', () => {
  const base = { curriculum: { title: 't', topic: 'x', groups: [{ id: 'all', title: 'All', rest: true }] }, glosses: {}, facts: {}, regions: atlasData.regions };
  assert.throws(() => buildLesson({ ...base, curriculum: { ...base.curriculum, groups: [{ id: 'a', title: 'A', regions: ['nope'] }] } }), /unknown region/);
  assert.throws(() => buildLesson({ ...base, curriculum: { ...base.curriculum, groups: [{ id: 'a', title: 'A', regions: ['putamen'] }] } }), /without a group/);
  const fact = { id: '6a1e7d0b-2c4f-4b8e-9a53-0d7c1e2b4f60', region: 'putamen', statement: 's', tier: 'established',
    artifact: { name: 'Paper', primaryUrl: 'https://doi.org/10.1/x' }, annotation: { text: 'quote', locator: 'Abstract' } };
  assert.doesNotThrow(() => buildLesson({ ...base, facts: { facts: [fact] } }));
  assert.throws(() => buildLesson({ ...base, facts: { facts: [{ ...fact, id: 'x' }] } }), /UUIDv4/);
  assert.throws(() => buildLesson({ ...base, facts: { facts: [{ ...fact, tier: 'contested' }] } }), /tier/);
  assert.throws(() => buildLesson({ ...base, facts: { facts: [{ ...fact, artifact: { name: 'P', primaryUrl: 'doi:1' } }] } }), /URL/);
  const core = line => buildLesson({ ...base, core: { core: [{ region: 'putamen', core: line }] } });
  assert.equal(core('helps control movement').core.putamen.text, 'helps control movement');
  assert.throws(() => core('Helps control movement'), /lower-case/);
  assert.throws(() => core('helps control movement.'), /period/);
  assert.throws(() => core('x'.repeat(CORE_MAX + 1)), /characters/);
  assert.throws(() => buildLesson({ ...base, core: { core: [{ region: 'nope', core: 'does things' }] } }), /unknown region/);
});

test('the regions taught first each have a core line, and no two core lines are the same', () => {
  const early = lesson.groups.slice(0, 6).flatMap(group => group.regions);
  const missing = early.filter(id => !lesson.core[id]);
  // The insula entry's label in the model is unclear, so it waits for a person.
  assert.deepEqual(missing, ['insula-subcentral-gyrus-and-ant-and-post-sulci']);
  const lines = Object.values(lesson.core).map(entry => entry.text);
  assert.equal(new Set(lines).size, lines.length);
});

test('sourced facts and glosses are well formed', () => {
  for (const [region, facts] of Object.entries(lesson.facts)) {
    assert.ok(ids.has(region));
    for (const fact of facts) {
      assert.match(fact.source.url, /^https:\/\/(doi\.org|europepmc\.org)\//);
      assert.ok(fact.quote.length > 40 && fact.statement.length <= 220, fact.id);
    }
  }
  for (const gloss of Object.values(lesson.glosses)) assert.match(gloss.source.url, /^https:\/\/en\.wiktionary\.org\/wiki\//);
});

test('replay rebuilds cards and introductions; levels follow stability and drop after a miss', () => {
  const t0 = Date.UTC(2026, 0, 1);
  const events = [
    event('engagement', introActivity('putamen'), 'putamen', t0),
    event('attempt', attemptActivity(1), 'putamen', t0 + 1000, 1),
    event('attempt', attemptActivity(2), 'putamen', t0 + 4 * DAY, 1),
    event('attempt', attemptActivity(3), 'putamen', t0 + 15 * DAY, 1),
    event('engagement', introActivity('caudate-nucleus'), 'caudate-nucleus', t0),
    event('attempt', 'other-view/x', 'thalamus', t0, 1),
  ];
  const progress = replay(events, factIds);
  assert.deepEqual([...progress.introduced].sort(), ['caudate-nucleus', 'putamen']);
  assert.equal(ladderLevel(progress, 'caudate-nucleus'), 1);
  const high = ladderLevel(progress, 'putamen');
  assert.ok(high >= 3, `level ${high}`);
  const missed = replay([...events, event('attempt', attemptActivity(high), 'putamen', t0 + 40 * DAY, 0)], factIds);
  assert.ok(ladderLevel(missed, 'putamen') < high);
});

const always = () => 0;
const never = () => 0.99;
const flow = { hasFacts: () => false, available: () => true };
/** Introduces `ids` at `at`, each answered `score` a moment later. */
const learned = (ids, at, score = 1) => ids.flatMap(id => [
  event('engagement', introActivity(id), id, at), event('attempt', attemptActivity(1), id, at + 1000, score),
]);

test('the flow starts with a batch of up to three related regions, those with facts first', () => {
  const progress = replay([], factIds);
  const hasFacts = id => id === lesson.groups[0].regions[2];
  const step = pickStep(progress, lesson.groups, { hasFacts, available: () => true, random: never });
  assert.equal(step.kind, 'intro');
  assert.equal(step.regions.length, Math.min(BATCH_SIZE, lesson.groups[0].regions.length));
  assert.equal(step.regions[0], lesson.groups[0].regions[2]);
  for (const id of step.regions) assert.ok(lesson.groups[0].regions.includes(id));
});

test('no new batch while an introduced region is unanswered or more than three are due', () => {
  const t0 = Date.UTC(2026, 0, 1);
  const first = lesson.groups[0].regions.slice(0, 3);
  // Introduced but never answered: practised before anything new.
  const fresh = replay(first.map(id => event('engagement', introActivity(id), id, t0)), factIds);
  const step = pickStep(fresh, lesson.groups, { ...flow, random: always, now: new Date(t0 + 1000) });
  assert.equal(step.kind, 'question');
  assert.ok(first.includes(step.region));
  // Four regions due a month later: practice only.
  const four = [...first, lesson.groups[1].regions[0]];
  const due = replay(learned(four, t0), factIds);
  const later = { ...flow, random: always, now: new Date(t0 + 30 * DAY) };
  assert.equal(pickStep(due, lesson.groups, later).kind, 'question');
  // Three due: a batch may come, by chance.
  const three = replay(learned(first, t0), factIds);
  assert.equal(pickStep(three, lesson.groups, later).kind, 'intro');
  assert.equal(pickStep(three, lesson.groups, { ...later, random: never }).kind, 'question');
});

test('practice takes the most overdue region, skips the last ones asked, and never runs dry', () => {
  const t0 = Date.UTC(2026, 0, 1);
  const [a, b, c] = lesson.groups[0].regions;
  const events = [...learned([a], t0), ...learned([b], t0 + 5 * DAY), ...learned([c], t0 + 9 * DAY)];
  const progress = replay(events, factIds);
  const options = { ...flow, random: never, now: new Date(t0 + 60 * DAY) };
  assert.deepEqual(pickStep(progress, lesson.groups, options), { kind: 'question', region: a });
  assert.deepEqual(pickStep(progress, lesson.groups, { ...options, recent: [a] }), { kind: 'question', region: b });
  // A miss comes back once FSRS has it due again, minutes later.
  const missed = replay([...events, event('attempt', attemptActivity(1), c, t0 + 60 * DAY, 0)], factIds);
  const soon = pickStep(missed, lesson.groups, { ...options, now: new Date(t0 + 60 * DAY + 15 * 60_000), recent: [a, b] });
  assert.deepEqual(soon, { kind: 'question', region: c });
  // Nothing due and nothing new: the least-remembered region, not one just asked.
  const all = replay(learned([a, b, c], t0), factIds);
  const quiet = pickStep(all, [{ regions: [a, b, c] }], { ...flow, random: never, now: new Date(t0 + 1000), recent: [a] });
  assert.equal(quiet.kind, 'question');
  assert.notEqual(quiet.region, a);
});

test('the card keeps its spot while its anchor drifts and glides when it must move', () => {
  const follower = createFollower({ tau: 0.1 });
  const bounds = { left: 0, top: 0, right: 800, bottom: 600 };
  const frame = (x, y, seconds) => follower.step({
    anchor: [x, y], around: { left: x - 20, right: x + 20, top: y - 20, bottom: y + 20 }, w: 200, h: 80, bounds, seconds,
  });
  const first = frame(400, 300, 0);
  const offset = [first.x - 400, first.y - 300];
  // Small drift over many frames: the offset stays, no jump to another side.
  let shown = first;
  for (let i = 1; i <= 60; i++) shown = frame(400 + i, 300 + i / 2, 1 / 60);
  const settled = [shown.x - 460, shown.y - 330];
  assert.ok(Math.abs(settled[0] - offset[0]) < 0.5 && Math.abs(settled[1] - offset[1]) < 0.5, `${settled} vs ${offset}`);
  // Drifting to the top edge forces a new spot below the anchor; the card glides there over several frames.
  let prev = { box: frame(460, 330, 1 / 60), y: 330 };
  let biggest = 0;
  for (let y = 326; y >= 40; y -= 4) {
    const box = frame(460, y, 1 / 60);
    biggest = Math.max(biggest, Math.abs((box.y - y) - (prev.box.y - prev.y)));
    assert.ok(box.y >= 0 && box.y + 80 <= 600);
    prev = { box, y };
  }
  assert.ok(prev.box.y > 40, 'moved below the anchor');
  assert.ok(biggest < 40, `largest jump ${biggest}px`);
  assert.equal(damp(0, 10, 0, 0.1), 0);
  assert.ok(Math.abs(damp(0, 10, 2, 0.1) - 10) < 1e-6);
});

test('questions follow the ladder: far distractors first, then family, then neighbours', () => {
  const known = new Set();
  const opts = { known, confusions: {}, webgl: true, random: seeded(3) };
  const l1 = makeQuestion(atlas, 'putamen', 1, opts);
  assert.equal(l1.options.length, 2);
  const other = atlasData.regions.find(r => r.id === l1.options.find(o => o !== 'putamen'));
  assert.notEqual(other.category, 'deep_grey');
  const l3 = makeQuestion(atlas, 'putamen', 3, opts);
  assert.equal(l3.options.length, 4);
  assert.equal(l3.view, 1);
  const neighbours = new Set(atlasData.regions.find(r => r.id === 'putamen').neighbours.map(n => n.id));
  assert.ok(l3.options.filter(o => o !== 'putamen').some(o => neighbours.has(o)));
  const l4 = makeQuestion(atlas, 'putamen', 4, opts);
  assert.equal(l4.mode, 'find');
  assert.equal(l4.anchors, false);
  const l5 = makeQuestion(atlas, 'putamen', 5, opts);
  assert.equal(l5.stage, 'slice');
  assert.ok(l5.slice && sliceIndex.axes[l5.slice.axis].slices[l5.slice.index]);
  const noGl = makeQuestion(atlas, 'putamen', 2, { ...opts, webgl: false });
  assert.equal(noGl.stage, 'slice');
});

test('distractors never include a region\'s own parts or composite', () => {
  for (let seed = 1; seed < 30; seed++) {
    const q = makeQuestion(atlas, 'thalamus', 3, { known: new Set(), confusions: {}, webgl: true, random: seeded(seed) });
    for (const option of q.options) assert.ok(option === 'thalamus' || !atlasData.regions.find(r => r.id === 'thalamus').members.includes(option));
    const p = makeQuestion(atlas, 'pulvinar', 2, { known: new Set(), confusions: {}, webgl: true, random: seeded(seed) });
    assert.ok(!p.options.includes('thalamus'));
  }
});

test('confusions steer neighbour questions, and relations read sensibly', () => {
  const confusions = addConfusion({}, 'putamen', 'claustrum-like-made-up');
  assert.deepEqual(Object.keys(confusions), ['claustrum-like-made-up|putamen']);
  const real = addConfusion({}, 'putamen', 'insula-subcentral-gyrus-and-ant-and-post-sulci');
  const q = makeQuestion(atlas, 'putamen', 3, { known: new Set(), confusions: real, webgl: true, random: seeded(5) });
  assert.ok(q.options.includes('insula-subcentral-gyrus-and-ant-and-post-sulci'));
  const putamen = atlas.byId.get('putamen');
  const caudate = atlas.byId.get('caudate-nucleus');
  assert.equal(relation(putamen, caudate), 'lateral to');
  assert.match(locationLine(atlas, 'pons', new Set(), atlasData.anchors), /^It lies /);
});

test('quote matching tolerates typography but not changed words', () => {
  assert.ok(normalize('The “hippocampus” — in rats').includes(normalize('the "hippocampus" - in rats')));
  assert.ok(!normalize('larger in males').includes(normalize('larger in females')));
});
