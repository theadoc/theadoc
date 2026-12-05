import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fft, fft2, kspace, phantom, reconstruct, shift2 } from 'theadoc/mri';

const close = (/** @type {number} */ a, /** @type {number} */ b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

test('fft of a single cosine has two peaks of half the length', () => {
  const n = 16;
  const re = Float64Array.from({ length: n }, (_, t) => Math.cos(2 * Math.PI * 3 * t / n));
  const im = new Float64Array(n);
  fft(re, im);
  for (let k = 0; k < n; k++) close(Math.hypot(re[k], im[k]), k === 3 || k === n - 3 ? n / 2 : 0);
});

test('fft2 then its inverse returns the phantom, and Parseval holds', () => {
  const n = 32;
  const image = phantom(n);
  const re = Float64Array.from(image), im = new Float64Array(n * n);
  fft2(re, im, n);
  let energyK = 0, energyImage = 0;
  for (let i = 0; i < n * n; i++) { energyK += re[i] ** 2 + im[i] ** 2; energyImage += image[i] ** 2; }
  close(energyK / (n * n), energyImage, 1e-6);
  fft2(re, im, n, true);
  for (let i = 0; i < n * n; i++) { close(re[i], image[i], 1e-6); close(im[i], 0, 1e-9); }
});

test('one k-space point and its mirror give a stripe pattern', () => {
  const n = 16, kx = 2, ky = 1, c = n / 2;
  const re = new Float64Array(n * n), im = new Float64Array(n * n);
  re[(c + ky) * n + c + kx] = 1;
  re[(c - ky) * n + c - kx] = 1;
  const image = reconstruct(re, im, n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      close(image.re[y * n + x], 2 * Math.cos(2 * Math.PI * (kx * x + ky * y) / n) / (n * n));
      close(image.im[y * n + x], 0);
    }
  }
});

test('shift2 is its own inverse and centres frequency zero', () => {
  const n = 8;
  const data = Float64Array.from({ length: n * n }, (_, i) => i);
  shift2(shift2(data, n), n);
  data.forEach((v, i) => close(v, i));
  const { re } = kspace(new Float64Array(n * n).fill(1), n);
  close(re[(n / 2) * n + n / 2], n * n);
});

test('activation raises only the active patch', () => {
  const n = 64;
  const rest = phantom(n), task = phantom(n, { activation: 0.03 });
  let changed = 0;
  for (let i = 0; i < n * n; i++) if (task[i] !== rest[i]) changed++;
  assert.ok(changed > 10 && changed < 100, `${changed} pixels changed`);
});
