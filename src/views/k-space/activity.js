import { observe } from 'theadoc';
import { fitCanvas, kspace, paintGray, paintKSpace, paintSigned, phantom, reconstruct } from 'theadoc/mri';

/** @typedef {'full' | 'centre' | 'edge' | 'lines' | 'half' | 'spike'} Preset */

const N = 128;
const C = N / 2;
/** Radius, in k-space points, that splits the centre from the edge. */
const CENTRE = 10;
/** Where the bad sample lands, from the centre, and how strong it is against the centre value. */
const SPIKE = { kx: 23, ky: -17, strength: 0.25 };

const kCanvas = /** @type {HTMLCanvasElement} */ (document.querySelector('#kspace'));
const imageCanvas = /** @type {HTMLCanvasElement} */ (document.querySelector('#image'));
const stripeCanvas = /** @type {HTMLCanvasElement} */ (document.querySelector('#stripe'));
const caption = /** @type {HTMLElement} */ (document.querySelector('#caption'));
const kept = /** @type {HTMLElement} */ (document.querySelector('#kept'));
const gain = /** @type {HTMLElement} */ (document.querySelector('#gain'));
const probeText = /** @type {HTMLElement} */ (document.querySelector('#probe-text'));
const size = /** @type {HTMLInputElement} */ (document.querySelector('#size'));
const sizeValue = /** @type {HTMLOutputElement} */ (document.querySelector('#size-value'));
const presetButtons = /** @type {NodeListOf<HTMLButtonElement>} */ (document.querySelectorAll('#presets button'));

const CAPTIONS = /** @type {Record<Preset, string>} */ ({
  full: 'Every point of k-space measured: the inverse transform gives the slice back exactly. Hover over k-space to see which stripe pattern each point stands for.',
  centre: `Only the centre, about ${Math.round(100 * Math.PI * CENTRE ** 2 / N ** 2)}% of k-space. The broad stripes carry where it is bright and where dark, so the head and its contrast stay; the edges blur and ripple.`,
  edge: 'Only the outside: without the broad stripes the large even areas vanish, and what is left is edges and fine detail. The image is shown brighter to make up for it.',
  lines: 'Every other line of k-space skipped, which halves the scan time. The stripes left cannot tell a point from one half a field of view away, so the head wraps onto itself: aliasing.',
  half: 'Only half of k-space, yet the whole head is still there, everywhere at once. Each point of k-space belongs to the whole image. For a real-valued image the two halves mirror each other, so scanners can measure a little over half and save time (partial Fourier).',
  spike: 'One bad sample, from a spark in the scanner for instance. One point in k-space is one stripe pattern, so it lays stripes across the whole image. Erase the bright dot to remove them.',
});

const full = kspace(phantom(N), N);
const DC = Math.hypot(full.re[C * N + C], full.im[C * N + C]);
/** 1 where the scanner measured. */
const mask = new Uint8Array(N * N).fill(1);
let spikeOn = false;
/** @type {Preset} */
let preset = 'full';
/** @type {{ x: number, y: number } | undefined} */
let hover;

const kOff = document.createElement('canvas');
const imageOff = document.createElement('canvas');
/** Measured k-space: the full data, masked, plus the spike if on. */
const kre = new Float64Array(N * N), kim = new Float64Array(N * N);

// ---- model ---------------------------------------------------------------

/** @param {Preset} name */
function applyPreset(name) {
  preset = name;
  spikeOn = name === 'spike';
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const r = Math.hypot(x - C, y - C);
      mask[y * N + x] = name === 'centre' ? +(r <= CENTRE)
        : name === 'edge' ? +(r > CENTRE)
        : name === 'lines' ? +((y - C) % 2 === 0)
        : name === 'half' ? +(y >= C)
        : 1;
    }
  }
  for (const button of presetButtons) button.setAttribute('aria-pressed', String(button.dataset.preset === name));
  caption.textContent = CAPTIONS[name];
  update();
}

function measured() {
  for (let i = 0; i < N * N; i++) {
    kre[i] = mask[i] ? full.re[i] : 0;
    kim[i] = mask[i] ? full.im[i] : 0;
  }
  if (spikeOn) {
    const i = (C + SPIKE.ky) * N + C + SPIKE.kx;
    if (mask[i]) kre[i] += SPIKE.strength * full.re[C * N + C];
  }
}

function update() {
  measured();
  const { re, im } = reconstruct(kre, kim, N);
  const magnitude = new Float64Array(N * N);
  let peak = 0;
  for (let i = 0; i < N * N; i++) { magnitude[i] = Math.hypot(re[i], im[i]); peak = Math.max(peak, magnitude[i]); }
  // Keep the full image's brightness unless that leaves the picture too dark to see.
  const hi = peak < 0.6 ? Math.max(peak, 1e-6) : 1;
  gain.textContent = hi < 0.95 ? `(shown ${hi < 0.1 ? Math.round(1 / hi) : (1 / hi).toFixed(1)}× brighter)` : '';
  paintGray(imageOff, magnitude, N, 0, hi);
  paintKSpace(kOff, kre, kim, N, { mask, range: 4.5, peak: DC });
  let count = 0;
  for (let i = 0; i < N * N; i++) count += mask[i];
  kept.textContent = `${(100 * count / (N * N)).toFixed(count === N * N || count === 0 ? 0 : 1)}% of k-space measured.`;
  imageCanvas.dataset.ready = '';
  draw();
  describe();
}

// ---- drawing -------------------------------------------------------------

/** @param {HTMLCanvasElement} target @param {HTMLCanvasElement} source */
function blit(target, source) {
  const { ctx, width, height } = fitCanvas(target);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(source, 0, 0, width, height);
  return { ctx, width, height };
}

function draw() {
  blit(imageCanvas, imageOff);
  const { ctx, width } = blit(kCanvas, kOff);
  const unit = width / N;
  ctx.strokeStyle = '#ffffff55';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo((C + 0.5) * unit, 0); ctx.lineTo((C + 0.5) * unit, width);
  ctx.moveTo(0, (C + 0.5) * unit); ctx.lineTo(width, (C + 0.5) * unit);
  ctx.stroke();
  if (spikeOn && mask[(C + SPIKE.ky) * N + C + SPIKE.kx]) {
    ctx.strokeStyle = '#7fd3ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc((C + SPIKE.kx + 0.5) * unit, (C + SPIKE.ky + 0.5) * unit, 9, 0, 2 * Math.PI);
    ctx.stroke();
  }
  if (hover) {
    ctx.strokeStyle = '#7fd3ff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc((hover.x + 0.5) * unit, (hover.y + 0.5) * unit, Math.max(2, (+size.value - 0.5) * unit), 0, 2 * Math.PI);
    ctx.stroke();
  }
}

/** Describes the stripe pattern under the pointer, or the centre. */
function describe() {
  const { x, y } = hover ?? { x: C + 3, y: C - 2 };
  const kx = x - C, ky = y - C;
  const i = y * N + x;
  const amplitude = Math.hypot(kre[i], kim[i]);
  const phase = Math.atan2(kim[i], kre[i]);
  const values = new Float64Array(64 * 64);
  for (let py = 0; py < 64; py++) {
    for (let px = 0; px < 64; px++) {
      values[py * 64 + px] = Math.cos(2 * Math.PI * (kx * px + ky * py) / 64 + phase);
    }
  }
  paintSigned(stripeCanvas, values, 64, 1.1);
  const share = amplitude / DC;
  const strength = !mask[i] ? 'not measured, so left out of the sum'
    : share > 0.01 ? `${(100 * share).toFixed(1)}% as strong as the centre`
    : share > 0 ? `${(100 * share).toPrecision(1)}% as strong as the centre` : 'zero';
  const where = hover ? 'Under the pointer' : 'For example';
  probeText.textContent = kx === 0 && ky === 0
    ? `${where}: the centre of k-space, no stripes at all. It holds the average brightness of the slice.`
    : `${where}: ${kx} across, ${-ky} up from the centre. Stripes ${Math.hypot(kx, ky).toFixed(1)} times across the field of view, ${strength}.`;
}

// ---- brushing ------------------------------------------------------------

/** @param {PointerEvent} event */
function pointAt(event) {
  const rect = kCanvas.getBoundingClientRect();
  const x = Math.floor(((event.clientX - rect.left) / rect.width) * N);
  const y = Math.floor(((event.clientY - rect.top) / rect.height) * N);
  return x >= 0 && y >= 0 && x < N && y < N ? { x, y } : undefined;
}

/** @param {{ x: number, y: number }} at */
function paintMask(at) {
  const value = /** @type {HTMLInputElement} */ (document.querySelector('input[name="mode"]:checked')).value === 'restore' ? 1 : 0;
  const r = +size.value - 0.5;
  for (let y = Math.max(0, Math.floor(at.y - r)); y <= Math.min(N - 1, Math.ceil(at.y + r)); y++) {
    for (let x = Math.max(0, Math.floor(at.x - r)); x <= Math.min(N - 1, Math.ceil(at.x + r)); x++) {
      if (Math.hypot(x - at.x, y - at.y) <= r) mask[y * N + x] = value;
    }
  }
}

let painting = false;
let frame = 0;
function schedule() {
  if (!frame) frame = requestAnimationFrame(() => { frame = 0; update(); });
}

kCanvas.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  const at = pointAt(event);
  if (!at) return;
  event.preventDefault();
  kCanvas.setPointerCapture(event.pointerId);
  painting = true;
  hover = at;
  if (preset !== 'spike') for (const button of presetButtons) button.setAttribute('aria-pressed', 'false');
  caption.textContent = /** @type {HTMLInputElement} */ (document.querySelector('input[name="mode"]:checked')).value === 'restore'
    ? 'Restoring measurements: the image takes back what those stripes contribute.'
    : 'Erasing measurements: the image loses exactly the stripe patterns you remove. Near the centre it loses broad shapes, near the edge fine detail.';
  paintMask(at);
  schedule();
});
kCanvas.addEventListener('pointermove', event => {
  hover = pointAt(event);
  if (painting && hover) paintMask(hover);
  if (painting) schedule();
  else { draw(); describe(); }
});
kCanvas.addEventListener('pointerup', () => {
  if (!painting) return;
  painting = false;
  observe({ effort: 0.3 });
});
kCanvas.addEventListener('pointerleave', () => {
  if (painting) return;
  hover = undefined;
  draw();
  describe();
});

for (const button of presetButtons) {
  button.addEventListener('click', () => {
    applyPreset(/** @type {Preset} */ (button.dataset.preset));
    observe({ effort: 0.3 });
  });
}
size.addEventListener('input', () => { sizeValue.textContent = size.value; draw(); });
sizeValue.textContent = size.value;

new ResizeObserver(draw).observe(kCanvas);
applyPreset('full');
