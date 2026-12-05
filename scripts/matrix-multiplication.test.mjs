import assert from 'node:assert/strict';
import test from 'node:test';
import { EXAMPLE, grade, matrix, nextField, nextLevel, pair, randomPair } from '../src/views/matrix-multiplication/exercise.mjs';

test('the tutorial pair multiplies to the original mentor’s result', () => {
  assert.deepEqual(EXAMPLE.product, { rows: 2, cols: 2, values: [12, -1, 26, -3] });
});

test('pair multiplies non-square matrices', () => {
  const { product } = pair(matrix(1, 3, [1, 2, 3]), matrix(3, 2, [1, 0, 0, 1, 2, 2]));
  assert.deepEqual(product, { rows: 1, cols: 2, values: [7, 8] });
});

test('randomPair keeps inner sizes equal and sides within the level', () => {
  for (let i = 0; i < 200; i++) {
    const { a, b, product } = randomPair({ maxSize: 3, maxValue: 10 });
    assert.equal(a.cols, b.rows);
    for (const side of [a.rows, a.cols, b.cols]) assert.ok(side >= 1 && side <= 3);
    assert.equal(product.values.length, a.rows * b.cols);
    for (const value of [...a.values, ...b.values]) assert.ok(value >= -2 && value <= 7);
  }
});

test('nextLevel always raises values and sometimes sizes', () => {
  assert.deepEqual(nextLevel({ maxSize: 2, maxValue: 8 }, () => 0.5), { maxSize: 2, maxValue: 9 });
  assert.deepEqual(nextLevel({ maxSize: 2, maxValue: 8 }, () => 0.9), { maxSize: 3, maxValue: 9 });
});

test('grade accepts prefixes of the answer as pending', () => {
  assert.equal(grade('26', 26), 'correct');
  assert.equal(grade('2', 26), 'pending');
  assert.equal(grade('', 26), 'pending');
  assert.equal(grade('-', -3), 'pending');
  assert.equal(grade('−3', -3), 'correct');
  assert.equal(grade('3', -3), 'wrong');
  assert.equal(grade('27', 26), 'wrong');
});

test('nextField prefers the following open field, then the first open one', () => {
  assert.equal(nextField([true, false, false, false], 0), 1);
  assert.equal(nextField([false, true, true, true], 3), 0);
  assert.equal(nextField([false, false, true, true], 1), 0);
  assert.equal(nextField([true, true], 1), -1);
});
