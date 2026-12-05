import assert from 'node:assert/strict';
import test from 'node:test';
import { findMatches, prepareIndex } from '../src/shared/search-core.mjs';

const index = prepareIndex([
  { label: 'Fourier series', description: 'Add sines to build a wave.', tags: ['Mathematics'], path: 'fourier/' },
  { label: 'K-space', description: 'Brush k-space, see the image.', tags: ['MRI'], path: 'k-space/' },
  { label: 'Café map', description: 'Where the cafés are, with a fourier aside.', tags: ['geography'], path: 'cafe/' },
  { label: 'Fourier', description: '', tags: [], path: 'fourier-exact/' },
]);
const paths = (query, tag) => findMatches(index, query, tag).map(item => item.path);

test('an exact title comes first, then title words, then description-only matches', () => {
  assert.deepEqual(paths('fourier'), ['fourier-exact/', 'fourier/', 'cafe/']);
});

test('every word must match somewhere, accents and case ignored', () => {
  assert.deepEqual(paths('CAFE map'), ['cafe/']);
  assert.deepEqual(paths('fourier mri'), []);
});

test('math and mathematics find each other', () => {
  assert.deepEqual(paths('math'), ['fourier/']);
});

test('a tag alone filters; an empty query finds nothing', () => {
  assert.deepEqual(paths('', 'mri'), ['k-space/']);
  assert.deepEqual(paths('   '), []);
});

test('the original description is kept for display', () => {
  assert.equal(findMatches(index, 'café')[0].description, 'Where the cafés are, with a fourier aside.');
});
