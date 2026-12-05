import { observe } from 'theadoc';
import { fitCanvas, inferno, paintGray, phantom } from 'theadoc/mri';

/** Arrows per side. */
const N = 16;
const H = N / 2;
const TAU = 2 * Math.PI;

const spins = /** @type {HTMLCanvasElement} */ (document.querySelector('#spins'));
const coil = /** @type {HTMLCanvasElement} */ (document.querySelector('#coil'));
const pad = /** @type {HTMLCanvasElement} */ (document.querySelector('#pad'));
const recon = /** @type {HTMLCanvasElement} */ (document.querySelector('#recon'));
const caption = /** @type {HTMLElement} */ (document.querySelector('#caption'));
const lineButton = /** @type {HTMLButtonElement} */ (document.querySelector('#line'));
const allButton = /** @type {HTMLButtonElement} */ (document.querySelector('#all'));
const clearButton = /** @type {HTMLButtonElement} */ (document.querySelector('#clear'));
const stripes = /** @type {HTMLInputElement} */ (document.querySelector('#stripes'));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** Tissue per arrow: a 64-pixel phantom averaged in 4 × 4 blocks. */
const tissue = (() => {
  const fine = phantom(64);
  const out = new Float64Array(N * N);
  for (let i = 0; i < 64 * 64; i++) out[Math.floor(i / 64 / 4) * N + Math.floor((i % 64) / 4)] += fine[i] / 16;
  return out;
})();
const TOTAL = tissue.reduce((a, b) => a + b, 0);
const MOST = Math.max(...tissue);

/** The twist now shown, in turns across the slice; it glides between whole numbers. */
let k = { x: 0, y: 0 };
/** Measured sums by k-space point, keyed `kx,ky`. */
const measured = /** @type {Map<string, { re: number, im: number }>} */ (new Map());
/** Bumped to stop a running sweep. */
let run = 0;

// ---- physics -------------------------------------------------------------

/** The angle each arrow has turned to under twist `t`, counterclockwise. @param {{ x: number, y: number }} t @param {number} i */
const angle = (t, i) => -TAU * (t.x * (i % N) + t.y * Math.floor(i / N)) / N;

/** What the coil picks up: every arrow added up. @param {{ x: number, y: number }} t */
function sum(t) {
  let re = 0, im = 0;
  for (let i = 0; i < N * N; i++) {
    const a = angle(t, i);
    re += tissue[i] * Math.cos(a);
    im += tissue[i] * Math.sin(a);
  }
  return { re, im };
}

/** The image from the measured points only: each one's stripe pattern, added up. */
function rebuild() {
  const image = new Float64Array(N * N);
  for (const [key, s] of measured) {
    const [kx, ky] = key.split(',').map(Number);
    for (let i = 0; i < N * N; i++) {
      const a = angle({ x: kx, y: ky }, i);
      // Undo the twist: turn the sum back by each place's angle.
      image[i] += (s.re * Math.cos(a) + s.im * Math.sin(a)) / (N * N);
    }
  }
  return image;
}

// ---- drawing -------------------------------------------------------------

/** @param {number} a */
const hue = a => `hsl(${((a / TAU) * 360 % 360 + 360) % 360} 70% 42%)`;

/** @param {CanvasRenderingContext2D} ctx @param {number} x @param {number} y @param {number} length @param {number} a @param {number} width */
function arrow(ctx, x, y, length, a, width) {
  const ex = x + length * Math.cos(a), ey = y - length * Math.sin(a);
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  const head = Math.min(length * 0.45, width * 3.2);
  if (head < 1.5) return;
  ctx.beginPath();
  ctx.moveTo(ex, ey);
  ctx.lineTo(ex - head * Math.cos(a - 0.5), ey + head * Math.sin(a - 0.5));
  ctx.lineTo(ex - head * Math.cos(a + 0.5), ey + head * Math.sin(a + 0.5));
  ctx.closePath();
  ctx.fill();
}

function drawSpins() {
  const { ctx, width } = fitCanvas(spins);
  const s = width / N;
  ctx.clearRect(0, 0, width, width);
  for (let i = 0; i < N * N; i++) {
    const x = (i % N) * s, y = Math.floor(i / N) * s;
    const g = Math.round(255 - 70 * tissue[i] / MOST);
    ctx.fillStyle = `rgb(${g} ${g} ${Math.min(255, g + 8)})`;
    ctx.fillRect(x, y, s + 0.5, s + 0.5);
  }
  if (stripes.checked && (k.x || k.y)) {
    // The twist as light and dark bands: where arrows point right, and left.
    const step = 3;
    for (let py = 0; py < width; py += step) {
      for (let px = 0; px < width; px += step) {
        const c = Math.cos(-TAU * (k.x * (px / s - 0.5) + k.y * (py / s - 0.5)) / N);
        ctx.fillStyle = c > 0 ? `rgba(231 111 38 / ${0.2 * c})` : `rgba(44 90 200 / ${-0.2 * c})`;
        ctx.fillRect(px, py, step, step);
      }
    }
  }
  for (let i = 0; i < N * N; i++) {
    const cx = ((i % N) + 0.5) * s, cy = (Math.floor(i / N) + 0.5) * s;
    const a = angle(k, i);
    ctx.strokeStyle = ctx.fillStyle = hue(a);
    arrow(ctx, cx - 0.42 * s * Math.cos(a) * tissue[i] / MOST, cy + 0.42 * s * Math.sin(a) * tissue[i] / MOST,
      0.84 * s * tissue[i] / MOST, a, Math.max(1.2, s / 14));
  }
  spins.dataset.ready = '';
}

function drawCoil() {
  const { ctx, width, height } = fitCanvas(coil);
  ctx.clearRect(0, 0, width, height);
  const ox = width / 2, oy = height / 2;
  // The chain in tissue units, then zoomed so that a curled-up chain stays visible.
  const chain = [[0, 0]];
  let x = 0, y = 0, reach = 0;
  for (let i = 0; i < N * N; i++) {
    if (tissue[i] < 1e-3) continue;
    const a = angle(k, i);
    x += tissue[i] * Math.cos(a);
    y += tissue[i] * Math.sin(a);
    chain.push([x, y, a]);
    reach = Math.max(reach, Math.abs(x) / (width / 2), Math.abs(y) / (height / 2));
  }
  const base = 0.46 * width / TOTAL;
  const zoom = Math.max(1, Math.min(40, 0.9 / (reach * base)));
  const scale = base * zoom;
  ctx.strokeStyle = '#c9d3e6';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, oy); ctx.lineTo(width, oy); ctx.moveTo(ox, 0); ctx.lineTo(ox, height);
  ctx.stroke();
  ctx.lineWidth = 1.4;
  for (let j = 1; j < chain.length; j++) {
    ctx.strokeStyle = hue(chain[j][2]);
    ctx.beginPath();
    ctx.moveTo(ox + scale * chain[j - 1][0], oy - scale * chain[j - 1][1]);
    ctx.lineTo(ox + scale * chain[j][0], oy - scale * chain[j][1]);
    ctx.stroke();
  }
  ctx.strokeStyle = ctx.fillStyle = '#17253c';
  arrow(ctx, ox, oy, scale * Math.hypot(x, y), Math.atan2(y, x), 3);
  ctx.beginPath();
  ctx.arc(ox, oy, 3.5, 0, TAU);
  ctx.fill();
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillStyle = '#52606d';
  ctx.fillText(zoom > 1.05 ? `zoomed in ${zoom < 10 ? zoom.toFixed(1) : Math.round(zoom)}×` : 'all arrows in line', 10, 20);
}

const reconOff = document.createElement('canvas');

function drawPad() {
  const { ctx, width } = fitCanvas(pad);
  const s = width / N;
  ctx.clearRect(0, 0, width, width);
  for (const [key, v] of measured) {
    const [kx, ky] = key.split(',').map(Number);
    const t = Math.max(0, Math.log10(Math.hypot(v.re, v.im) / TOTAL * 1000) / 3);
    const [r, g, b] = inferno(Math.min(1, 0.12 + 0.88 * t));
    ctx.fillStyle = `rgb(${r} ${g} ${b})`;
    ctx.fillRect((kx + H) * s, (H - 1 - ky) * s, s + 0.5, s + 0.5);
  }
  ctx.strokeStyle = '#ffffff';
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo((H + 0.5) * s, 0); ctx.lineTo((H + 0.5) * s, width);
  ctx.moveTo(0, (H - 0.5) * s); ctx.lineTo(width, (H - 0.5) * s);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#2c4bb5';
  ctx.lineWidth = 2.5;
  ctx.strokeRect((k.x + H) * s + 1, (H - 1 - k.y) * s + 1, s - 2, s - 2);

  const image = rebuild();
  paintGray(reconOff, image, N, 0, MOST);
  const r = fitCanvas(recon);
  r.ctx.imageSmoothingEnabled = false;
  r.ctx.drawImage(reconOff, 0, 0, r.width, r.height);
}

function draw() {
  drawSpins();
  drawCoil();
  drawPad();
}

function describe() {
  const s = sum(k);
  const share = Math.hypot(s.re, s.im) / TOTAL;
  pad.setAttribute('aria-valuetext', `${k.x} across, ${k.y} up`);
  const count = `${measured.size} of ${N * N} points of k-space measured.`;
  caption.textContent = k.x === 0 && k.y === 0
    ? `No twist: all arrows point the same way, and the sum is all the tissue there is. This is the centre of k-space. ${count}`
    : `Twist ${k.x} across, ${k.y} up: the arrows turn ${Math.hypot(k.x, k.y).toFixed(1)} times across the slice. Their sum is ${share >= 0.01 ? Math.round(100 * share) : (100 * share).toFixed(1)}% as long as with no twist. ${count}`;
}

// ---- moving through k-space ----------------------------------------------

/** @param {number} kx @param {number} ky */
function record(kx, ky) {
  measured.set(`${kx},${ky}`, sum({ x: kx, y: ky }));
}

/**
 * Glides the twist to (kx, ky), records that point, and resolves false if
 * another move took over.
 * @param {number} kx @param {number} ky @param {number} ms @param {number} token
 */
function glide(kx, ky, ms, token) {
  const from = { ...k };
  return new Promise(resolve => {
    const start = performance.now();
    const step = (/** @type {number} */ now) => {
      if (token !== run) return resolve(false);
      const t = reducedMotion.matches || ms <= 0 ? 1 : Math.min(1, (now - start) / ms);
      k = { x: from.x + (kx - from.x) * t, y: from.y + (ky - from.y) * t };
      if (t >= 1) {
        k = { x: kx, y: ky };
        record(kx, ky);
        draw();
        describe();
        return resolve(true);
      }
      drawSpins();
      drawCoil();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

/** @param {number} kx @param {number} ky */
function moveTo(kx, ky) {
  kx = Math.max(-H, Math.min(H - 1, kx));
  ky = Math.max(-H, Math.min(H - 1, ky));
  if (kx === k.x && ky === k.y) return;
  run++;
  glide(kx, ky, 220, run);
  observe({ effort: 0.3 });
}

/** @param {number[]} rows @param {number} ms */
async function sweep(rows, ms) {
  const token = ++run;
  observe({ effort: 0.3 });
  for (const ky of rows) {
    if (!(await glide(-H, ky, ms * 2, token))) return;
    for (let kx = -H + 1; kx < H; kx++) if (!(await glide(kx, ky, ms, token))) return;
  }
}

/** @param {PointerEvent} event */
function padPoint(event) {
  const rect = pad.getBoundingClientRect();
  return {
    x: Math.floor(((event.clientX - rect.left) / rect.width) * N) - H,
    y: H - 1 - Math.floor(((event.clientY - rect.top) / rect.height) * N),
  };
}

let dragging = false;
pad.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  event.preventDefault();
  pad.focus();
  pad.setPointerCapture(event.pointerId);
  dragging = true;
  const p = padPoint(event);
  moveTo(p.x, p.y);
});
pad.addEventListener('pointermove', event => {
  if (!dragging) return;
  const p = padPoint(event);
  moveTo(p.x, p.y);
});
pad.addEventListener('lostpointercapture', () => { dragging = false; });

/** @type {Partial<Record<string, [number, number]>>} */
const keySteps = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
pad.addEventListener('keydown', event => {
  const step = keySteps[event.key];
  if (!step) return;
  event.preventDefault();
  moveTo(Math.round(k.x) + step[0], Math.round(k.y) + step[1]);
});

lineButton.addEventListener('click', () => sweep([Math.round(k.y)], 90));
allButton.addEventListener('click', () => {
  // Centre lines first, as many scans do, so the image shows up early.
  const rows = Array.from({ length: N }, (_, i) => i - H).sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
  sweep(rows, 14);
});
clearButton.addEventListener('click', () => {
  run++;
  measured.clear();
  record(Math.round(k.x), Math.round(k.y));
  draw();
  describe();
});
stripes.addEventListener('change', drawSpins);

new ResizeObserver(draw).observe(spins);
k = { x: 2, y: 1 };
record(0, 0);
record(2, 1);
draw();
describe();
