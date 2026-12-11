// The record-files rule (which image references a record's Olymp files hold)
// against theadoc-core's fixtures. Moved from theadoc-desktop's tests.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { imageReferences } from '../src/app/entities/records/record-files.mjs';

test('record files: image references come in core\'s file order', async () => {
  const examples = new URL('../vendor/thia-gestalts/examples/', import.meta.url);
  const records = new Map();
  for (const version of await readdir(examples)) {
    const list = await readFile(new URL(`${version}/records.json`, examples), 'utf8').then(JSON.parse, () => []);
    for (const record of list) records.set(JSON.stringify([record.kind, record.id]), record);
  }
  const cases = JSON.parse(await readFile(new URL('v8/files.json', examples), 'utf8'));
  assert.ok(cases.length);
  for (const { record, files } of cases) {
    assert.deepEqual(imageReferences(records.get(JSON.stringify(record))).map(ref => ref.id), files, record.join(' '));
  }
});
