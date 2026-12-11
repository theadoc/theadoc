import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  DAY, HALF_LIFE, caseFold, learningEvent, nameId, normalizeRef, report, summarize, topicRef,
} from '../src/shared/signals.mjs';

const now = 200 * DAY + 3_600_000;

test('topic refs follow the theadoc-core name identity', async () => {
  const fixtures = JSON.parse(await readFile(new URL('../vendor/thia-gestalts/examples/v1/identity.json', import.meta.url), 'utf8'));
  for (const pair of fixtures.equal) for (const { id, name } of pair) assert.equal(nameId(name), id, name);
  for (const pair of fixtures.distinct) {
    for (const { kind, id, name } of pair) if (kind !== 'note') assert.equal(nameId(name), id, name);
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

test('reports are validated as a whole', () => {
  assert.deepEqual(report({ about: ['topic:Maps', { ref: 'topic:maps', label: ' Maps ' }], score: -1 }),
    { about: [{ ref: 'topic:maps', label: 'Maps' }], score: -1 });
  assert.deepEqual(report({ about: ['topic:a'], data: { x: 1 } }), { about: [{ ref: 'topic:a' }], data: { x: 1 } });
  assert.equal(report({ about: [] }), undefined);
  assert.equal(report({ about: ['topic:a', 'nonsense'] }), undefined);
  for (const score of [0, 0.5, 3, -3, '1']) assert.equal(report({ about: ['topic:a'], score }), undefined, String(score));
  assert.equal(report({ about: [{ ref: 'topic:a', label: 3 }] }), undefined);
  assert.equal(report({ about: Array.from({ length: 33 }, (_, i) => `topic:${i}`) }), undefined);
});

let n = 0;
/** @param {string} source @param {any} input @param {number} at */
const event = (source, input, at) => learningEvent(/** @type {any} */ (report(input)), source, at, String(++n));

test('summaries decay events by age and add them up per ref', () => {
  const events = [
    event('theadoc/world-map', { about: [{ ref: 'wikidata:Q419', label: 'Peru' }, 'topic:geography'], score: 1 }, now),
    event('theadoc/world-map', { about: ['wikidata:Q419'], score: -1 }, now - HALF_LIFE),
    event('j2/cards', { about: ['topic:geography'] }, now),
  ];
  const [geography, peru] = summarize(events, { now });
  assert.equal(geography.ref, 'topic:geography');
  assert.equal(geography.effort, 2);
  assert.equal(geography.meanScore, 1);
  assert.deepEqual(geography.sources, ['j2/cards', 'theadoc/world-map']);
  assert.equal(peru.label, 'Peru');
  assert.equal(peru.effort, 1.5);
  assert.equal(peru.count, 2);
  assert.ok(Math.abs(/** @type {number} */ (peru.meanScore) - 1 / 1.5) < 1e-9);
});

test('summaries filter by namespace, refs and source, and limit', () => {
  const events = [
    event('theadoc/a', { about: ['vie-word:ăn', 'topic:x'], score: -2 }, now),
    event('theadoc/b', { about: ['vie-word:uống'] }, now - DAY),
  ];
  assert.deepEqual(summarize(events, { now, ns: 'vie-word' }).map(s => s.ref), ['vie-word:ăn', 'vie-word:uống']);
  assert.deepEqual(summarize(events, { now, refs: ['vie-word:UỐNG'] }).map(s => s.ref), ['vie-word:uống']);
  assert.deepEqual(summarize(events, { now, exclude: 'theadoc/a' }).map(s => s.ref), ['vie-word:uống']);
  assert.equal(summarize(events, { now, limit: 1 }).length, 1);
  assert.equal(summarize(events, { now, ns: 'vie-word' })[1].meanScore, null);
});
