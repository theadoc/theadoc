import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeTag, rankTags, tagKey, tagSamples } from '../src/shared/tags.mjs';

const day = 86_400_000;
const now = 40 * day;
const sample = (source, tag, weight, at = now) => tagSamples(source, [tag], 'practiced', weight, at)[0];

test('tags retain accents and group equivalent Unicode and spacing', () => {
  assert.equal(normalizeTag('  XIN   CHA\u0300O '), 'xin chào');
  assert.notEqual(normalizeTag('xin chào'), normalizeTag('xin chao'));
  assert.equal(tagKey(sample('typing', 'Xin Chào', 1)), tagKey(sample('typing', 'xin   chào', 0.5)));
  assert.deepEqual(tagSamples('typing', ['Vietnamese'], 'practiced', Infinity, now), []);
  assert.deepEqual(tagSamples('typing', ['   '], 'practiced', 1, now), []);
});

test('ranking selects the latest samples, excludes the caller and decays scores', () => {
  const samples = [
    sample('reader', 'self', 1),
    sample('typing', 'obsolete', 1, now - 31 * day),
    sample('typing', 'xin chào', 1, now - day),
    sample('typing', 'Xin Chào', 0.4),
    sample('another', 'xin chào', 1, now - 7 * day),
    sample('typing', 'cảm ơn', 0.8),
  ];
  assert.deepEqual(rankTags(samples, 'reader', 'practiced', 50, now), [
    { tag: 'cảm ơn', score: 0.8 },
    { tag: 'xin chào', score: 0.5 },
  ]);
});
