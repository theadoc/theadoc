// MRI views share these, imported as `theadoc/mri`: a radix-2 FFT in one and
// two dimensions, a procedural brain phantom, and canvas helpers that paint
// images and k-space. scripts/mri.test.mjs pins the transforms.

/**
 * In-place radix-2 FFT of a complex signal of power-of-two length. The
 * inverse divides by the length, so `fft` then inverse `fft` is the identity.
 * @param {Float64Array} re @param {Float64Array} im @param {boolean} [inverse]
 */
export function fft(re, im, inverse = false) {
  const n = re.length;
  if (n & (n - 1)) throw new Error(`FFT length ${n} is not a power of two`);
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  const sign = inverse ? 1 : -1;
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = sign * 2 * Math.PI / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const c = Math.cos(step * k), s = Math.sin(step * k);
        const a = start + k, b = a + half;
        const tr = re[b] * c - im[b] * s;
        const ti = re[b] * s + im[b] * c;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

/**
 * In-place 2D FFT of an n×n complex image stored row by row.
 * @param {Float64Array} re @param {Float64Array} im @param {number} n @param {boolean} [inverse]
 */
export function fft2(re, im, n, inverse = false) {
  const rowRe = new Float64Array(n), rowIm = new Float64Array(n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) { rowRe[x] = re[y * n + x]; rowIm[x] = im[y * n + x]; }
    fft(rowRe, rowIm, inverse);
    for (let x = 0; x < n; x++) { re[y * n + x] = rowRe[x]; im[y * n + x] = rowIm[x]; }
  }
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) { rowRe[y] = re[y * n + x]; rowIm[y] = im[y * n + x]; }
    fft(rowRe, rowIm, inverse);
    for (let y = 0; y < n; y++) { re[y * n + x] = rowRe[y]; im[y * n + x] = rowIm[y]; }
  }
}

/**
 * Swaps the quadrants of an n×n array (n even) in place, moving frequency zero
 * from the corner to the centre, at (n/2, n/2). It is its own inverse.
 * @template {Float64Array | Float32Array | Uint8Array} T
 * @param {T} data @param {number} n @returns {T}
 */
export function shift2(data, n) {
  const h = n / 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < n; x++) {
      const a = y * n + x;
      const b = (y + h) * n + ((x + h) % n);
      const t = data[a]; data[a] = data[b]; data[b] = t;
    }
  }
  return data;
}

/**
 * @typedef {{ cx: number, cy: number, a: number, b: number, turn?: number, value: number }} Ellipse
 * Centre, half-axes and turn (radians) in a square from −1 to 1, y pointing down.
 * Values add up where ellipses overlap, as in the Shepp–Logan phantom.
 */

/** @type {Ellipse[]} */
const BRAIN = [
  { cx: 0, cy: 0, a: 0.74, b: 0.93, value: 0.95 },           // scalp and skull marrow
  { cx: 0, cy: 0.01, a: 0.68, b: 0.87, value: -0.75 },       // cerebrospinal fluid
  { cx: 0, cy: 0.02, a: 0.645, b: 0.835, value: 0.45 },      // grey matter
  { cx: 0, cy: 0.04, a: 0.52, b: 0.68, value: 0.22 },        // white matter
  { cx: 0, cy: -0.02, a: 0.018, b: 0.8, value: -0.5 },       // the cleft between the hemispheres
  { cx: -0.11, cy: -0.06, a: 0.07, b: 0.25, turn: 0.32, value: -0.62 }, // lateral ventricles
  { cx: 0.11, cy: -0.06, a: 0.07, b: 0.25, turn: -0.32, value: -0.62 },
  { cx: 0, cy: 0.27, a: 0.035, b: 0.06, value: -0.6 },       // third ventricle
  { cx: -0.27, cy: 0.12, a: 0.08, b: 0.12, turn: -0.2, value: -0.12 }, // deep grey nuclei
  { cx: 0.27, cy: 0.12, a: 0.08, b: 0.12, turn: 0.2, value: -0.12 },
  { cx: -0.32, cy: -0.42, a: 0.025, b: 0.025, value: -0.3 }, // two small lesions
  { cx: 0.2, cy: 0.5, a: 0.02, b: 0.035, value: 0.25 },
];

/** The patch of cortex that lights up in the fMRI view, in phantom coordinates. */
export const ACTIVATION = { cx: 0.56, cy: -0.24, a: 0.06, b: 0.085, value: 0.67 };

/**
 * A slice through a head, n×n row by row, values about 0 to 1 (white matter
 * near 0.87, grey matter 0.65, fluid 0.2). `activation` raises the active
 * patch of cortex by that fraction, 0.02 for a 2% BOLD signal change.
 * Each pixel averages 3×3 samples, which softens the edges a little.
 * @param {number} n @param {{ activation?: number }} [options]
 */
export function phantom(n, { activation = 0 } = {}) {
  const shapes = [...BRAIN, { ...ACTIVATION, value: ACTIVATION.value * activation }];
  const out = new Float32Array(n * n);
  const sub = 3;
  for (let py = 0; py < n; py++) {
    for (let px = 0; px < n; px++) {
      let sum = 0;
      for (let sy = 0; sy < sub; sy++) {
        for (let sx = 0; sx < sub; sx++) {
          const x = ((px + (sx + 0.5) / sub) / n) * 2 - 1;
          const y = ((py + (sy + 0.5) / sub) / n) * 2 - 1;
          for (const e of shapes) if (inside(e, x, y)) sum += e.value;
        }
      }
      out[py * n + px] = sum / (sub * sub);
    }
  }
  return out;
}

/** @param {Ellipse} e @param {number} x @param {number} y */
export function inside(e, x, y) {
  const c = Math.cos(e.turn ?? 0), s = Math.sin(e.turn ?? 0);
  const dx = x - e.cx, dy = y - e.cy;
  const u = (dx * c + dy * s) / e.a, v = (-dx * s + dy * c) / e.b;
  return u * u + v * v <= 1;
}

/**
 * The centred k-space of a real image: its 2D FFT with frequency zero at
 * (n/2, n/2).
 * @param {ArrayLike<number>} image @param {number} n
 */
export function kspace(image, n) {
  const re = Float64Array.from(image), im = new Float64Array(n * n);
  fft2(re, im, n);
  return { re: shift2(re, n), im: shift2(im, n) };
}

/**
 * The image back from centred k-space: undo the shift, inverse 2D FFT. The
 * inputs are left as they were.
 * @param {Float64Array} kre @param {Float64Array} kim @param {number} n
 */
export function reconstruct(kre, kim, n) {
  const re = shift2(Float64Array.from(kre), n), im = shift2(Float64Array.from(kim), n);
  fft2(re, im, n, true);
  return { re, im };
}

// ---- painting ------------------------------------------------------------

/**
 * Paints n×n values into `canvas` (resized to n×n) with `color(i)` giving
 * [r, g, b] for value index i. Draw the canvas scaled with smoothing off.
 * @param {HTMLCanvasElement} canvas @param {number} n @param {(i: number) => [number, number, number]} color
 */
export function paint(canvas, n, color) {
  if (canvas.width !== n) canvas.width = n;
  if (canvas.height !== n) canvas.height = n;
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  const pixels = ctx.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    const [r, g, b] = color(i);
    pixels.data[i * 4] = r; pixels.data[i * 4 + 1] = g; pixels.data[i * 4 + 2] = b; pixels.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}

/** @param {number} v */
const byte = v => Math.max(0, Math.min(255, Math.round(v * 255)));

/**
 * Greyscale, `lo` black and `hi` white.
 * @param {HTMLCanvasElement} canvas @param {ArrayLike<number>} data @param {number} n @param {number} [lo] @param {number} [hi]
 */
export function paintGray(canvas, data, n, lo = 0, hi = 1) {
  return paint(canvas, n, i => { const v = byte((data[i] - lo) / (hi - lo)); return [v, v, v]; });
}

/**
 * Signed values: blue below zero, white at zero, orange-red above, full at ±`scale`.
 * @param {HTMLCanvasElement} canvas @param {ArrayLike<number>} data @param {number} n @param {number} scale
 */
export function paintSigned(canvas, data, n, scale) {
  return paint(canvas, n, i => {
    const t = Math.max(-1, Math.min(1, data[i] / scale));
    return t >= 0
      ? [byte(1 - 0.05 * t), byte(1 - 0.62 * t), byte(1 - 0.9 * t)]
      : [byte(1 + 0.85 * t), byte(1 + 0.55 * t), byte(1 + 0.12 * t)];
  });
}

/**
 * Log magnitude of complex k-space, dark to bright, against its own largest
 * value. `mask[i] === 0` paints that point as removed.
 * @param {HTMLCanvasElement} canvas @param {Float64Array} re @param {Float64Array} im @param {number} n
 * @param {{ mask?: Uint8Array, range?: number, peak?: number }} [options] range: decades shown below
 * the peak; peak: the value painted brightest, by default the largest here
 */
export function paintKSpace(canvas, re, im, n, { mask, range = 4, peak = 0 } = {}) {
  if (!peak) for (let i = 0; i < n * n; i++) peak = Math.max(peak, Math.hypot(re[i], im[i]));
  const floor = peak * 10 ** -range;
  return paint(canvas, n, i => {
    if (mask && !mask[i]) return [236, 240, 247];
    const m = Math.hypot(re[i], im[i]);
    const t = m <= floor ? 0 : Math.log10(m / floor) / range;
    return inferno(Math.min(1, t));
  });
}

/** A short dark-violet-orange-yellow ramp for k-space magnitude. @param {number} t @returns {[number, number, number]} */
export function inferno(t) {
  const stops = [[0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164]];
  const x = t * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  const [a, b] = [stops[i], stops[i + 1]];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

/**
 * Fits a canvas's backing store to its CSS size at the device pixel ratio
 * and returns a context in CSS pixels.
 * @param {HTMLCanvasElement} canvas
 */
export function fitCanvas(canvas) {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const { width, height } = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(width * ratio)), h = Math.max(1, Math.round(height * ratio));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { ctx, width, height };
}

/** A seeded random source (mulberry32) with a normal sampler. @param {number} seed */
export function random(seed) {
  let s = seed >>> 0;
  const uniform = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
  return { uniform, normal };
}
