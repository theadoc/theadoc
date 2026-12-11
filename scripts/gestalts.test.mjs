// What theadoc writes to Olymp must conform to theadoc-core's vendored formats.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { gestalts, pin, root, treeDigest } from './gestalts.mjs';
import { noteRecords } from '../src/shared/records.mjs';

const { check, kinds } = await gestalts();

test('the vendored tree matches its pin; refresh it with scripts/vendor-gestalts.sh', async () => {
  assert.equal(await treeDigest(), (await pin()).treeSha256);
});

test('the vendored schemas cover the kinds theadoc writes', () => {
  for (const kind of ['artifact', 'card', 'note']) assert.ok(kinds.includes(kind), kind);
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
