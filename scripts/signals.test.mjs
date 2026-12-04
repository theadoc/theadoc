import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  DAY, addObservation, bucketKey, caseFold, expired, nameId, normalizeRef, observation, summarize, topicRef,
} from '../src/shared/signals.mjs';

const now = 200 * DAY + 3_600_000;

test('topic refs follow the theadoc-core name identity', async () => {
  const fixtures = JSON.parse(await readFile(new URL('../../theadoc-core/examples/v1/identity.json', import.meta.url), 'utf8').catch(() => 'null'));
  if (fixtures) {
    for (const pair of fixtures.equal) for (const { id, name } of pair) assert.equal(nameId(name), id, name);
    for (const pair of fixtures.distinct) {
      for (const { kind, id, name } of pair) if (kind !== 'note') assert.equal(nameId(name), id, name);
    }
  }
  assert.equal(caseFold('STRAẞE'), 'strasse');
  assert.equal(caseFold('ΣΊΣΥΦΟΣ'), caseFold('σίσυφος'.replace('ς', 'σ')));
  assert.equal(topicRef(`  Bézier${String.fromCodePoint(0xa0)}CURVES `), 'topic:bézier curves');
  assert.equal(nameId('   '), undefined);
});

test('refs are namespaced, tidied and validated', () => {
  assert.equal(normalizeRef('vie-word:  XIN   CHÀO '), 'vie-word:xin chào');
  assert.notEqual(normalizeRef('vie-word:xin chào'), normalizeRef('vie-word:xin chao'));
  assert.equal(normalizeRef('wikidata:q64'), 'wikidata:Q64');
  for (const bad of ['Q64', ':x', 'Vie-word:x', 'vie_word:x', 'topic:  ', 'wikidata:Berlin', 'wikidata:Q064', `topic:${'x'.repeat(161)}`, 7]) {
    assert.equal(normalizeRef(bad), undefined, String(bad));
  }
});

test('observations are validated as a whole', () => {
  assert.deepEqual(observation({ about: ['topic:Maps', { ref: 'topic:maps', label: ' Maps ' }], score: 0.5 }),
    { about: [{ ref: 'topic:maps', label: 'Maps' }], effort: 1, score: 0.5 });
  assert.equal(observation({ about: [] }), undefined);
  assert.equal(observation({ about: ['topic:a', 'nonsense'] }), undefined);
  assert.equal(observation({ about: ['topic:a'], effort: 0 }), undefined);
  assert.equal(observation({ about: ['topic:a'], score: 1.5 }), undefined);
  assert.equal(observation({ about: [{ ref: 'topic:a', label: 3 }] }), undefined);
  assert.equal(observation({ about: Array.from({ length: 33 }, (_, i) => `topic:${i}`) }), undefined);
});

/** Adds observations to an in-memory store the way the host does. */
function store() {
  /** @type {Map<string, import('../src/shared/signals.mjs').Bucket>} */
  const buckets = new Map();
  return {
    buckets,
    /** @param {string} source @param {unknown} input @param {number} at */
    add(source, input, at) {
      const observed = observation(input);
      assert.ok(observed);
      for (const bucket of addObservation(key => buckets.get(key), source, observed, at)) buckets.set(bucketKey(bucket), bucket);
    },
  };
}

test('buckets sum a day per source and ref', () => {
  const { buckets, add } = store();
  add('reader', { about: [{ ref: 'vie-word:ăn', label: 'ăn' }], score: 0 }, now);
  add('reader', { about: ['vie-word:ăn'], effort: 0.5, score: 1 }, now + 1000);
  add('reader', { about: ['vie-word:ăn'], effort: 0.3 }, now + 2000);
  add('reader', { about: ['vie-word:ăn'] }, now + DAY);
  assert.equal(buckets.size, 2);
  const [first] = buckets.values();
  assert.deepEqual(first, {
    v: 1, source: 'reader', ref: 'vie-word:ăn', day: 200, label: 'ăn',
    effort: 1.8, scored: 1.5, scoreSum: 0.5, count: 3, last: now + 2000,
  });
});

test('summaries decay by age, exclude a source and filter by namespace', () => {
  const { buckets, add } = store();
  add('typing', { about: [{ ref: 'vie-word:cơm', label: 'cơm' }], score: 1 }, now - 7 * DAY);
  add('reader', { about: ['vie-word:cơm'], score: 0 }, now);
  add('reader', { about: ['vie-word:ăn'], score: 0 }, now);
  add('world-map', { about: [{ ref: 'wikidata:Q36', label: 'Poland' }], score: 1 }, now);
  add('old', { about: ['vie-word:cũ'] }, now - 91 * DAY);
  const all = [...buckets.values()];
  assert.ok(expired(all.at(-1), now));
  const words = summarize(all, { now, ns: 'vie-word' });
  assert.deepEqual(words.map(({ ref, effort, meanScore, sources, label }) => ({ ref, effort, meanScore, sources, label })), [
    { ref: 'vie-word:cơm', effort: 1.5, meanScore: 1 / 3, sources: ['reader', 'typing'], label: 'cơm' },
    { ref: 'vie-word:ăn', effort: 1, meanScore: 0, sources: ['reader'], label: 'ăn' },
  ]);
  assert.deepEqual(summarize(all, { now, exclude: 'reader', ns: 'vie-word' }).map(s => s.ref), ['vie-word:cơm']);
  assert.deepEqual(summarize(all, { now, refs: ['wikidata:q36'] }).map(s => s.label), ['Poland']);
  assert.deepEqual(summarize(all, { now, ns: ['wikidata', 'topic'] }).map(s => s.ref), ['wikidata:Q36']);
  assert.equal(summarize(all, { now, limit: 1 }).length, 1);
});
