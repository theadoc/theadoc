import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { entries, topics } from '../src/catalog.mjs';
import { buildLearningGraph } from './learning-graph.mjs';
import { activityLearning } from './learning-pages.mjs';

const common = JSON.parse(readFileSync(new URL('../vendor/thia-gestalts/common/v3.json', import.meta.url)));
const view = (catalog, slug) => catalog.find((entry) => entry.slug === slug);

const defaultNames = (graph, slug) => view(graph.eventEntries, slug).defaults
  .map((id) => [...graph.records.values()].find((record) => record.id === id).name);

test('learner events default to directly addressed topics and exercise assessments', () => {
  const catalog = structuredClone(entries);
  const getTargets = (slug) => defaultNames(buildLearningGraph(catalog, common, topics), slug).map((name) => ({ name }));
  assert.deepEqual(getTargets('mse').map(({ name }) => name), ['Mean Squared Error', 'Squared Error']);
  assert.deepEqual(getTargets('rounding').map(({ name }) => name), [
    'Round to the nearest tenth', 'Rounding', 'Decimal Place Value',
  ]);

  const rounding = view(catalog, 'rounding');
  rounding.learning.exercises[0].topics = [rounding.learning.topics[1]];
  assert.deepEqual(getTargets('rounding').map(({ name }) => name), [
    'Round to the nearest tenth', 'Decimal Place Value',
  ]);
});

test('inconsistent author metadata fails before generation', () => {
  const invalid = [
    [({ topics }) => { topics[0].target.id = 'name:00'; }, /Unresolved topics target/],
    [({ topics }) => { topics[0].target.kind = 'skill'; }, /Invalid topics target/],
    [({ answers, teaches }) => { answers[0] = teaches[0]; }, /Invalid answers target/],
    [({ records }) => { records.push(records[0]); }, /Duplicate Gestalt record/],
    [({ topics }) => { topics[0].weight = 1.01; }, /Invalid topics weight/],
    [({ topics }) => { topics[0].weight = NaN; }, /Invalid topics weight/],
  ];
  for (const [modify, error] of invalid) {
    const catalog = structuredClone(entries);
    modify(view(catalog, 'mse').learning);
    assert.throws(() => buildLearningGraph(catalog, common, topics), error);
  }
});

test('questions are indexed and can be answered at exercise scope', () => {
  const catalog = structuredClone(entries);
  const rounding = view(catalog, 'rounding');
  const exercise = rounding.learning.exercises[0];
  exercise.answers = rounding.learning.answers;
  const graph = buildLearningGraph(catalog, common, topics);
  const [question] = rounding.learning.records.filter(({ kind }) => kind === 'question');
  const links = graph.backlinks.get(`question:${question.id}`);
  assert.deepEqual(links.map(({ exercise }) => exercise?.id), [undefined, 'nearest-tenth']);
  assert.match(activityLearning(graph.byActivity.get(rounding.activity), exercise), /Questions answered/);
  assert.ok(!view(graph.eventEntries, 'rounding').defaults.includes(question.id));
  assert.ok(view(graph.eventEntries, 'rounding').targets.some(({ id }) => id === question.id));
});

test('zero-weight links remain in the graph while unrated links still render', () => {
  const catalog = structuredClone(entries);
  const mse = view(catalog, 'mse');
  mse.learning.topics[0].weight = 0;
  delete mse.learning.topics[1].weight;
  const graph = buildLearningGraph(catalog, common, topics);
  const markup = activityLearning(graph.byActivity.get(mse.activity));
  assert.doesNotMatch(markup, />Mean Squared Error</);
  assert.match(markup, />Squared Error</);
  assert.equal(view(graph.eventEntries, 'mse').defaults.length, 2);
});

test('a view may report any target it declares or links, and nothing else', () => {
  const graph = buildLearningGraph(structuredClone(entries), common, topics);
  const worldMap = view(graph.eventEntries, 'world-map');
  assert.ok(worldMap.targets.some(({ id }) => id.endsWith(':world-map/country/ken')));
  assert.ok(!worldMap.targets.some(({ name }) => name === 'Rounding'));
  assert.deepEqual(worldMap.defaults, []);
});

const topicId = (graph, name) => `topic:${[...graph.records.values()].find((record) => record.name === name).id}`;

test('topic links gather views under broader topics across sources', () => {
  const graph = buildLearningGraph(structuredClone(entries), common, topics);
  const mathematics = topicId(graph, 'Mathematics');
  const descendants = graph.topicGraph.descendants(mathematics).map(({ topic }) => topic.name);
  for (const name of ['Statistics', 'Mean Squared Error', 'Rounding', 'Bézier Curves']) assert.ok(descendants.includes(name), name);
  const tones = topicId(graph, 'Vietnamese tones');
  assert.deepEqual(graph.topicGraph.broader(tones).map(({ name }) => name).sort(), ['Phonetics', 'Vietnamese']);
  assert.deepEqual(graph.topicGraph.related(topicId(graph, 'Linear Interpolation')).map(({ name }) => name), ['Bézier Curves']);
});

test('topic link cycles are tolerated', () => {
  const folders = structuredClone(topics);
  const mathematics = folders.find(({ slug }) => slug === 'mathematics');
  const statistics = folders.find(({ slug }) => slug === 'statistics');
  mathematics.links.push({ subject: { kind: 'topic', id: mathematics.record.id }, relation: 'within',
    object: { kind: 'topic', id: statistics.record.id } });
  const graph = buildLearningGraph(structuredClone(entries), common, folders);
  const names = graph.topicGraph.descendants(topicId(graph, 'Mathematics'), 10).map(({ topic }) => topic.name);
  assert.equal(new Set(names).size, names.length);
  assert.ok(!names.includes('Mathematics'));
});

test('invalid topic links and mismatched topic ids fail', () => {
  const invalid = [
    [(links) => { links[0].relation = 'broader'; }, /Invalid topic link/],
    [(links) => { links[0].object.id = 'name:00'; }, /Unresolved topic link target/],
    [(links) => { links[0].object = links[0].subject; }, /Self-referential topic link/],
    [(links) => { links.push(structuredClone(links[0])); }, /Duplicate topic link/],
    [(links) => { links.push({ ...structuredClone(links[2]), subject: links[2].object, object: links[2].subject }); },
      /Duplicate topic link/],
    [(links, learning) => { learning.records[0].name = 'Bezier Curves'; }, /does not match its name/],
  ];
  for (const [modify, error] of invalid) {
    const catalog = structuredClone(entries);
    const { learning } = view(catalog, 'bezier');
    modify(learning.topicLinks, learning);
    assert.throws(() => buildLearningGraph(catalog, common, topics), error);
  }
});

test('artifacts carry URLs and facts rest on declared records', async () => {
  const { nameId } = await import('../src/name-id.mjs');
  const artifact = { kind: 'artifact', id: nameId('Wikipedia: Rounding'), name: 'Wikipedia: Rounding',
    primaryUrl: 'https://en.wikipedia.org/w/index.php?title=Rounding&oldid=1', urls: { archive: 'https://web.archive.org/x' } };
  const fact = { kind: 'fact', id: 'key:org.example.test:rounding/sourced', statement: 'Rounding has sources.',
    basedOn: [{ kind: 'artifact', id: artifact.id }] };
  const build = (modify = () => {}) => {
    const catalog = structuredClone(entries);
    const records = view(catalog, 'rounding').learning.records;
    const [a, f] = [structuredClone(artifact), structuredClone(fact)];
    modify(a, f, records);
    records.push(a, f);
    return buildLearningGraph(catalog, common, topics);
  };
  assert.deepEqual(build().records.get(`fact:${fact.id}`).basedOn, fact.basedOn);
  const invalid = [
    [(a) => { a.primaryUrl = 'ftp://x'; }, /Invalid Gestalt record/],
    [(a) => { a.urls = { '': 'https://x' }; }, /Invalid Gestalt record/],
    [(a) => { a.name = 'Other'; }, /Artifact .* does not match its name/],
    [(a) => { a.isbn = '1'; }, /Invalid Gestalt record/],
    [(a, f) => { f.basedOn = [{ kind: 'topic', id: a.id }]; }, /Invalid Gestalt record/],
    [(a, f) => { f.basedOn = [{ kind: 'artifact', id: nameId('Missing') }]; }, /Unresolved basedOn/],
  ];
  for (const [modify, error] of invalid) assert.throws(() => build(modify), error);
});

test('bulk targets are allowed in events but stay out of the graph', () => {
  const catalog = structuredClone(entries);
  const exercise = view(catalog, 'world-map').learning.exercises[0];
  const prefix = 'key:example.thia.vizint:word/zz-test/';
  const fact = (word) => ({ kind: 'fact', id: `${prefix}${word}/recognize`, statement: `Recognize “${word}”` });
  exercise.bulk = { prefix, records: [fact('perché'), fact('casa')] };
  const graph = buildLearningGraph(catalog, common, topics);
  const [set] = view(graph.eventEntries, 'world-map').bulk;
  assert.equal(set.exercise, exercise.id);
  assert.deepEqual(set.records.map(({ id }) => id), [fact('casa').id, fact('perché').id]);
  assert.ok(!graph.records.has(`fact:${fact('casa').id}`));
  assert.ok(!view(graph.eventEntries, 'world-map').targets.some(({ id }) => id.startsWith(prefix)));

  const invalid = [
    [{ prefix, records: [fact('perché')] }, /Invalid Gestalt record/],
    [{ prefix, records: [fact('per ché')] }, /Invalid Gestalt record/],
    [{ prefix, records: [fact('casa'), fact('casa')] }, /Duplicate Gestalt record/],
    [{ prefix, records: [{ ...fact('casa'), id: 'key:example.thia.vizint:word/zz-other/casa' }] }, /outside/],
    [{ prefix: 'word/zz-test/', records: [fact('casa')] }, /Invalid bulk targets/],
    [{ prefix, records: [] }, /Invalid bulk targets/],
  ];
  for (const [bulk, error] of invalid) {
    const broken = structuredClone(entries);
    view(broken, 'world-map').learning.exercises[0].bulk = bulk;
    assert.throws(() => buildLearningGraph(broken, common, topics), error);
  }
});
