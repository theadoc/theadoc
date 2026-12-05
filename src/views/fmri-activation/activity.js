import { observe } from 'theadoc';
import { ACTIVATION, fitCanvas, kspace, paintGray, paintKSpace, paintSigned, phantom, random, reconstruct } from 'theadoc/mri';

const N = 64;
const C = N / 2;
const SCANS = 60;
const BLOCK = 10;
/** Brightness of grey matter, against which noise is given in percent. */
const GREY = 0.65;
/** Scans a second while playing: a real scan every 2 s, shown 8 times faster. */
const SPEED = 4;

const volumeCanvas = /** @type {HTMLCanvasElement} */ (document.querySelector('#volume'));
const kCanvas = /** @type {HTMLCanvasElement} */ (document.querySelector('#kspace'));
const diffImageCanvas = /** @type {HTMLCanvasElement} */ (document.querySelector('#diff-image'));
const diffKCanvas = /** @type {HTMLCanvasElement} */ (document.querySelector('#diff-k'));
const timeline = /** @type {HTMLCanvasElement} */ (document.querySelector('#timeline'));
const play = /** @type {HTMLButtonElement} */ (document.querySelector('#play'));
const scrub = /** @type {HTMLInputElement} */ (document.querySelector('#scrub'));
const scrubValue = /** @type {HTMLOutputElement} */ (document.querySelector('#scrub-value'));
const activation = /** @type {HTMLInputElement} */ (document.querySelector('#activation'));
const activationValue = /** @type {HTMLOutputElement} */ (document.querySelector('#activation-value'));
const noise = /** @type {HTMLInputElement} */ (document.querySelector('#noise'));
const noiseValue = /** @type {HTMLOutputElement} */ (document.querySelector('#noise-value'));
const caption = /** @type {HTMLElement} */ (document.querySelector('#caption'));
const scanNumber = /** @type {HTMLElement} */ (document.querySelector('#scan-number'));
const phaseLabel = /** @type {HTMLElement} */ (document.querySelector('#phase-label'));
const waiting = /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('.waiting'));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** @param {number} t scan index from 0 */
const isTask = t => Math.floor(t / BLOCK) % 2 === 1;

/** The same noise every time, so the sliders scale it rather than redraw it. */
const normals = (() => {
  const { normal } = random(7);
  return Array.from({ length: SCANS }, () => Float32Array.from({ length: 2 * N * N }, normal));
})();

/** @type {{ kre: Float64Array, kim: Float64Array, image: Float64Array }[]} */
let scans = [];
/** Index of the scan shown, from 0. */
let now = SCANS - 1;
let voxel = Math.floor((ACTIVATION.cy + 1) / 2 * N) * N + Math.floor((ACTIVATION.cx + 1) / 2 * N);
let kpoint = C * N + C;

function simulate() {
  const rest = kspace(phantom(N), N);
  const task = kspace(phantom(N, { activation: +activation.value }), N);
  // Complex noise of this size per k-space point gives image noise of σ per pixel.
  const s = +noise.value * N;
  scans = normals.map((z, t) => {
    const clean = isTask(t) ? task : rest;
    const kre = Float64Array.from(clean.re, (v, i) => v + s * z[2 * i]);
    const kim = Float64Array.from(clean.im, (v, i) => v + s * z[2 * i + 1]);
    return { kre, kim, image: reconstruct(kre, kim, N).re };
  });
}

/** Means over task and rest scans up to and including scan `upto`. @param {number} upto */
function averages(upto) {
  const sum = () => ({ kre: new Float64Array(N * N), kim: new Float64Array(N * N), image: new Float64Array(N * N), count: 0 });
  const task = sum(), rest = sum();
  for (let t = 0; t <= upto; t++) {
    const into = isTask(t) ? task : rest;
    const scan = scans[t];
    for (let i = 0; i < N * N; i++) { into.kre[i] += scan.kre[i]; into.kim[i] += scan.kim[i]; into.image[i] += scan.image[i]; }
    into.count++;
  }
  for (const a of [task, rest]) {
    for (let i = 0; i < N * N; i++) { a.kre[i] /= a.count || 1; a.kim[i] /= a.count || 1; a.image[i] /= a.count || 1; }
  }
  return { task, rest };
}

/** Change from the rest average in percent, for the picked voxel and k-space point, every scan. */
function courses() {
  const { rest } = averages(SCANS - 1);
  const base = rest.image[voxel] || 1e-9;
  const mr = rest.kre[kpoint], mi = rest.kim[kpoint];
  const m2 = mr * mr + mi * mi || 1e-18;
  return {
    voxel: scans.map(s => 100 * (s.image[voxel] / base - 1)),
    // The part of the change along the rest value's direction, relative to its length.
    kpoint: scans.map(s => 100 * ((s.kre[kpoint] * mr + s.kim[kpoint] * mi) / m2 - 1)),
  };
}

// ---- drawing -------------------------------------------------------------

const offscreen = {
  volume: document.createElement('canvas'), k: document.createElement('canvas'),
  diffImage: document.createElement('canvas'), diffK: document.createElement('canvas'),
};

/**
 * @param {HTMLCanvasElement} target @param {HTMLCanvasElement} source
 * @param {'voxel' | 'kpoint'} mark
 */
function blit(target, source, mark) {
  const { ctx, width, height } = fitCanvas(target);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(source, 0, 0, width, height);
  const unit = width / N;
  const i = mark === 'voxel' ? voxel : kpoint;
  const x = (i % N + 0.5) * unit, y = (Math.floor(i / N) + 0.5) * unit;
  ctx.lineWidth = 2;
  ctx.strokeStyle = mark === 'voxel' ? '#ff8a4c' : '#5fb3ff';
  ctx.beginPath();
  if (mark === 'voxel') ctx.rect(x - unit * 1.2, y - unit * 1.2, unit * 2.4, unit * 2.4);
  else ctx.arc(x, y, Math.max(5, unit * 1.3), 0, 2 * Math.PI);
  ctx.stroke();
  void height;
}

function drawPanels() {
  const scan = scans[now];
  paintGray(offscreen.volume, scan.image, N, 0, 1);
  paintKSpace(offscreen.k, scan.kre, scan.kim, N, { range: 4 });
  const { task, rest } = averages(now);
  const ready = task.count > 0 && rest.count > 0;
  const dImage = new Float64Array(N * N), dre = new Float64Array(N * N), dim = new Float64Array(N * N);
  if (ready) {
    for (let i = 0; i < N * N; i++) {
      dImage[i] = task.image[i] - rest.image[i];
      dre[i] = task.kre[i] - rest.kre[i];
      dim[i] = task.kim[i] - rest.kim[i];
    }
  }
  paintSigned(offscreen.diffImage, dImage, N, Math.max(0.012, 1.3 * ACTIVATION.value * +activation.value));
  if (ready) paintKSpace(offscreen.diffK, dre, dim, N, { range: 2.5 });
  else paintGray(offscreen.diffK, dre, N);
  for (const w of waiting) w.hidden = ready;
  blit(volumeCanvas, offscreen.volume, 'voxel');
  blit(kCanvas, offscreen.k, 'kpoint');
  blit(diffImageCanvas, offscreen.diffImage, 'voxel');
  blit(diffKCanvas, offscreen.diffK, 'kpoint');
  volumeCanvas.dataset.ready = '';
  scanNumber.textContent = `${now + 1} of ${SCANS}`;
  phaseLabel.textContent = isTask(now) ? 'during the task' : 'at rest';
  phaseLabel.classList.toggle('task', isTask(now));
  return { task, rest, ready };
}

function drawTimeline() {
  const { ctx, width, height } = fitCanvas(timeline);
  ctx.clearRect(0, 0, width, height);
  const left = 40, right = 18, top = 8, bottom = 20;
  const c = courses();
  const range = Math.max(1, ...c.voxel.map(Math.abs)) * 1.1;
  /** @param {number} t */
  const x = t => left + (width - left - right) * (t + 0.5) / SCANS;
  /** @param {number} v */
  const y = v => top + (height - top - bottom) * (0.5 - Math.max(-range, Math.min(range, v)) / (2 * range));
  ctx.fillStyle = '#fde8dc';
  for (let t = 0; t < SCANS; t += BLOCK) if (isTask(t)) ctx.fillRect(x(t - 0.5), top, x(t + BLOCK - 0.5) - x(t - 0.5), height - top - bottom);
  ctx.strokeStyle = '#c9d3e6';
  ctx.lineWidth = 1;
  ctx.font = '500 11px system-ui, sans-serif';
  ctx.fillStyle = '#52606d';
  ctx.textAlign = 'right';
  const step = range > 8 ? 5 : range > 3 ? 2 : 1;
  for (let v = -Math.floor(range / step) * step; v <= range; v += step) {
    ctx.beginPath(); ctx.moveTo(left, y(v)); ctx.lineTo(width - right, y(v)); ctx.stroke();
    ctx.fillText(`${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}%`, left - 5, y(v) + 4);
  }
  ctx.textAlign = 'center';
  for (let t = 0; t <= SCANS; t += 10) ctx.fillText(`${t * 2} s`, x(t - 0.5), height - 5);
  for (const [values, color] of /** @type {const} */ ([[c.kpoint, '#1c7ed6'], [c.voxel, '#d9480f']])) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let t = 0; t <= now; t++) t ? ctx.lineTo(x(t), y(values[t])) : ctx.moveTo(x(t), y(values[t]));
    ctx.stroke();
  }
  ctx.strokeStyle = '#17253c';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(x(now), top); ctx.lineTo(x(now), height - bottom); ctx.stroke();
}

/** @param {ReturnType<typeof drawPanels>} a */
function describe({ task, rest, ready }) {
  const percent = (/** @type {number} */ v) => `${v < 0 ? '−' : ''}${Math.abs(v) < 0.1 ? Math.abs(v).toFixed(3) : Math.abs(v).toFixed(1)}%`;
  if (!ready) {
    caption.textContent = `Scans 1 to ${BLOCK} are rest, before the first task block. Play, or drag the scan slider, to see the task blocks come in.`;
    return;
  }
  const base = rest.image[voxel] || 1e-9;
  const change = 100 * (task.image[voxel] - rest.image[voxel]) / base;
  const error = 100 * +noise.value / base * Math.sqrt(1 / task.count + 1 / rest.count);
  const mr = rest.kre[kpoint], mi = rest.kim[kpoint];
  const kChange = 100 * Math.hypot(task.kre[kpoint] - mr, task.kim[kpoint] - mi) / (Math.hypot(mr, mi) || 1e-9);
  const centre = kpoint === C * N + C ? 'The centre of k-space' : 'The picked point of k-space';
  const voxelText = error > 0 && Math.abs(change) < 2 * error
    ? `The picked voxel averages ${percent(change)} more during the task, give or take ${percent(error)}: not yet clear of the noise.`
    : `The picked voxel averages ${percent(change)} more during the task${error > 0 ? ` (give or take ${percent(error)})` : ''}, after ${task.count} task and ${rest.count} rest scans.`;
  caption.textContent = `${voxelText} ${centre} differs by ${percent(kChange)}: the activation is spread thin over all of k-space, and comes together only in the image.`;
}

function draw() {
  const summary = drawPanels();
  drawTimeline();
  describe(summary);
  scrub.value = String(now + 1);
  scrubValue.textContent = `${now + 1}`;
}

function labels() {
  activationValue.textContent = `${(100 * ACTIVATION.value * +activation.value / GREY).toFixed(1)}%`;
  noiseValue.textContent = `${(100 * +noise.value / GREY).toFixed(1)}% per scan`;
}

// ---- interaction ---------------------------------------------------------

/** @type {number | undefined} */
let timer;
function stop() {
  if (timer !== undefined) clearInterval(timer);
  timer = undefined;
  play.textContent = '▶ Play';
}
play.addEventListener('click', () => {
  if (timer !== undefined) return stop();
  if (now >= SCANS - 1) now = 0;
  play.textContent = '❚❚ Pause';
  observe({ effort: 0.3 });
  if (reducedMotion.matches) { now = SCANS - 1; draw(); stop(); return; }
  timer = setInterval(() => {
    now++;
    draw();
    if (now >= SCANS - 1) stop();
  }, 1000 / SPEED);
  draw();
});
scrub.addEventListener('input', () => { stop(); now = +scrub.value - 1; draw(); observe({ effort: 0.3 }); });
for (const slider of [activation, noise]) {
  slider.addEventListener('input', () => { labels(); simulate(); draw(); observe({ effort: 0.3 }); });
}

/** @param {HTMLCanvasElement} canvas @param {MouseEvent} event */
function cellAt(canvas, event) {
  const rect = canvas.getBoundingClientRect();
  const x = Math.min(N - 1, Math.max(0, Math.floor((event.clientX - rect.left) / rect.width * N)));
  const y = Math.min(N - 1, Math.max(0, Math.floor((event.clientY - rect.top) / rect.height * N)));
  return y * N + x;
}
for (const canvas of [volumeCanvas, diffImageCanvas]) {
  canvas.addEventListener('click', event => { voxel = cellAt(canvas, event); draw(); observe({ effort: 0.3 }); });
}
for (const canvas of [kCanvas, diffKCanvas]) {
  canvas.addEventListener('click', event => { kpoint = cellAt(canvas, event); draw(); observe({ effort: 0.3 }); });
}
timeline.addEventListener('click', event => {
  const rect = timeline.getBoundingClientRect();
  stop();
  now = Math.max(0, Math.min(SCANS - 1, Math.floor((event.clientX - rect.left - 40) / (rect.width - 58) * SCANS)));
  draw();
});

labels();
simulate();
new ResizeObserver(draw).observe(/** @type {HTMLElement} */ (document.querySelector('#grid')));
