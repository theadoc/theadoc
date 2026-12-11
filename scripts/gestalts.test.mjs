// What theadoc writes to Olymp must conform to theadoc-core's vendored formats.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { gestalts, pin, root, treeDigest } from './gestalts.mjs';
import { CARD_KEYS, cardRecord, noteRecords, reviewEvent } from '../src/shared/records.mjs';
import { isLearningEvent, learningEvent, report } from '../src/shared/signals.mjs';

const { check, kinds } = await gestalts();

test('the vendored tree matches its pin; refresh it with scripts/vendor-gestalts.sh', async () => {
  assert.equal(await treeDigest(), (await pin()).treeSha256);
});

test('the vendored schemas cover the kinds theadoc writes', () => {
  for (const kind of ['artifact', 'card', 'learningEvent', 'note']) assert.ok(kinds.includes(kind), kind);
});

test('core examples conform at their newest versions', async () => {
  const dirs = (await readdir(new URL('examples/', root))).filter(name => /^v\d+$/u.test(name));
  const newest = `v${Math.max(...dirs.map(name => Number(name.slice(1))))}`;
  const records = JSON.parse(await readFile(new URL(`examples/${newest}/records.json`, root), 'utf8'));
  assert.ok(records.length);
  for (const record of records) assert.deepEqual(check(record), [], `${record.kind} ${record.id}`);
});

test('a note written in a view, and its artifact, conform', () => {
  let n = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  for (const preview of [undefined, { mediaType: 'image/webp' }]) {
    const { note, artifact, thumbnail } = noteRecords(
      { text: 'Bézier: endpoints only', view: { title: 'Bézier curves', url: 'https://theadoc.example/views/bezier/', preview } }, uuid);
    assert.deepEqual(check(note), []);
    assert.deepEqual(check(thumbnail ? { ...artifact, thumbnail } : artifact), []);
  }
});

const uuids = () => { let n = 0; return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`; };

test('CARD_KEYS are the card schema\'s fields', async () => {
  const schema = JSON.parse(await readFile(new URL('gestalts/card/v2.json', root), 'utf8'));
  assert.deepEqual([...CARD_KEYS].sort(), [...new Set(['kind', 'id', ...Object.keys(schema.properties)])].sort());
});

test('cards built in the editor conform, and edits keep fields the editor does not show', async () => {
  const uuid = uuids();
  const fresh = cardRecord({ front: 'xin chào', back: 'hello', tags: [' Vietnamese ', '', 'Vietnamese'] }, undefined, uuid);
  assert.deepEqual(check(fresh), []);
  assert.deepEqual(fresh.tags, ['Vietnamese']);
  const examples = JSON.parse(await readFile(new URL('examples/v6/records.json', root), 'utf8')).filter(r => r.kind === 'card');
  for (const example of examples) {
    const edited = cardRecord({ front: example.front + ' (edited)', back: example.back, tags: [], suspended: false }, example, uuid);
    assert.deepEqual(check(edited), []);
    assert.equal(edited.id, example.id);
    assert.deepEqual(edited.about, example.about);
    assert.deepEqual(edited.related, example.related);
    assert.equal('tags' in edited || 'suspended' in edited, false);
  }
  assert.throws(() => cardRecord({ front: ' ', back: 'x' }));
});

test('a card side without text keeps its image, and needs one', async () => {
  const imageOnly = JSON.parse(await readFile(new URL('examples/v8/records.json', root), 'utf8'))
    .find(record => record.kind === 'card' && !('front' in record));
  const edited = cardRecord({ front: '', back: 'il piatto (edited)' }, imageOnly);
  assert.deepEqual(check(edited), []);
  assert.deepEqual(edited.frontImage, imageOnly.frontImage);
  assert.equal('front' in edited, false);
  assert.throws(() => cardRecord({ front: 'x', back: '' }, imageOnly));
});

test('a card review is a learning event that conforms', () => {
  for (const score of /** @type {const} */ ([-2, -1, 1, 2])) {
    const event = reviewEvent('5c1e8a0e-3f4b-4d2a-9b7c-2e6f8a9d0b13', score, 1765000000000, uuids());
    assert.deepEqual(check(event), []);
    assert.deepEqual(event.about, [{ ref: 'card:5c1e8a0e-3f4b-4d2a-9b7c-2e6f8a9d0b13' }]);
  }
});

test('what a view reports becomes a conforming learning event, and malformed reports are refused', () => {
  const uuid = uuids();
  const reports = [
    { about: [{ ref: 'wikidata:q419', label: 'Peru' }, 'topic:Geography'], score: -1, data: { answer: 'wikidata:Q298' } },
    { about: ['vie-word:Xin  chào'] },
    { about: ['topic:rounding'], score: 2 },
  ];
  for (const input of reports) {
    const reported = report(input);
    assert.ok(reported);
    assert.deepEqual(check(learningEvent(reported, 'theadoc/world-map', 1765000000000, uuid())), []);
  }
  for (const bad of [{ about: [] }, { about: ['topic:x'], score: 0 }, { about: ['topic:x'], score: 0.5 },
    { about: ['topic:x'], score: 3 }, { about: ['nope'] }, { about: ['topic:x'], data: [1] }]) {
    assert.equal(report(bad), undefined, JSON.stringify(bad));
  }
});

test('core example learning events are what isLearningEvent accepts', async () => {
  const events = JSON.parse(await readFile(new URL('examples/v7/records.json', root), 'utf8'));
  for (const event of events) assert.ok(isLearningEvent(event), event.id);
});
