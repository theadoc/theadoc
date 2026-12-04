import assert from 'node:assert/strict';
import test from 'node:test';
import { buildGraph, nearMiss } from './signals-graph.mjs';
import { validateDatasetRefs, validateSignals, valuesAt } from './signal-manifest.mjs';

test('near misses catch slips but not distinct short segments', () => {
  for (const [a, b] of [['vie-word', 'vie_word'], ['vie-word', 'vieword'], ['wikidata', 'wikidat'], ['topic', 'topics'], ['vie-word', 'vie-words']]) {
    assert.ok(nearMiss(a, b), `${a} ${b}`);
  }
  for (const [a, b] of [['vie-word', 'ita-word'], ['ara-word', 'arz-word'], ['topic', 'wikidata'], ['vie-word', 'vie-word']]) {
    assert.ok(!nearMiss(a, b), `${a} ${b}`);
  }
});

test('ref paths read arrays, objects and indexes', () => {
  const data = { features: [{ properties: { id: 'Q1' } }, { properties: {} }], rows: [['a', 1], ['b', 2]], byCode: { X: { q: 'Q2' } } };
  assert.deepEqual(valuesAt(data, 'features[].properties.id'), ['Q1']);
  assert.deepEqual(valuesAt(data, 'rows[][0]'), ['a', 'b']);
  assert.deepEqual(valuesAt(data, 'byCode.*.q'), ['Q2']);
  assert.throws(() => valuesAt(data, 'rows[x]'), /Invalid ref path/);
});

test('signal declarations need a namespace and a note', () => {
  validateSignals({ emits: [{ ns: 'vie-word', values: 'a word', when: 'graded' }], reads: [{ ns: 'wikidata', use: 'bold' }] });
  assert.throws(() => validateSignals({ emits: [{ ns: 'Vie', when: 'x' }] }), /Invalid signal namespace/);
  assert.throws(() => validateSignals({ emits: [{ ns: 'topic' }] }), /when note/);
  assert.throws(() => validateSignals({ reads: [{ ns: 'topic', use: 'x', values: 'y' }] }), /Unknown signals.reads field values/);
  assert.throws(() => validateSignals({ emits: [{ ns: 'topic', when: 'a' }, { ns: 'topic', when: 'b' }] }), /Duplicate/);
  assert.throws(() => validateSignals({ sends: [] }), /Unknown signals field/);
  validateDatasetRefs([{ ns: 'wikidata', file: 'a.json', path: '[].wikidata' }]);
  assert.throws(() => validateDatasetRefs([{ ns: 'wikidata', file: 'a.json' }]), /file and a path/);
});

test('the checked-in views and datasets form a consistent graph', async () => {
  const { graph, problems } = await buildGraph();
  assert.deepEqual(problems, []);
  const wikidata = graph.namespaces.find(item => item.ns === 'wikidata');
  assert.ok(wikidata?.readers.some(reader => reader.view === 'history-map'));
  assert.ok(wikidata?.overlaps.some(({ a, b, shared }) => a === 'world-capitals' && b === 'world-cities' && shared > 100));
});
