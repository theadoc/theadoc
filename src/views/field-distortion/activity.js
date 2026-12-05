import { observe } from 'theadoc';

const canvas = /** @type {HTMLCanvasElement} */ (document.querySelector('#field'));
const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
const strength = /** @type {HTMLInputElement} */ (document.querySelector('#strength'));
const reset = /** @type {HTMLButtonElement} */ (document.querySelector('#reset'));
const PARA = '#c2410c', DIA = '#1d6fb8';

/** Particles at fractions of the canvas; sign +1 paramagnetic, −1 diamagnetic. @typedef {{ x: number, y: number, sign: number }} Particle */
/** @type {Particle[]} */
let particles = [];
const start = () => [
  { x: 0.33, y: 0.42, sign: 1 },
  { x: 0.62, y: 0.55, sign: -1 },
];

let w = 0, h = 0, radius = 20;
const shade = document.createElement('canvas');
const shadeCtx = /** @type {CanvasRenderingContext2D} */ (shade.getContext('2d'));
const CELL = 4;

/**
 * Field at (x, y) in units of the applied field B₀, which points right.
 * Each particle is a magnetisable cylinder: a uniform field inside, a 2D dipole outside.
 * k = (μ−1)/(μ+1), positive for paramagnetic, negative for diamagnetic.
 * @param {number} x @param {number} y
 */
function field(x, y) {
  let bx = 1, by = 0;
  const k0 = +strength.value, a2 = radius * radius;
  for (const p of particles) {
    const k = k0 * p.sign;
    const dx = x - p.x * w, dy = y - p.y * h, r2 = dx * dx + dy * dy;
    if (r2 < a2) { bx += k; continue; }
    const f = k * a2 / (r2 * r2);
    bx += f * (dx * dx - dy * dy);
    by += f * 2 * dx * dy;
  }
  return [bx, by];
}

function draw() {
  // Background: the change in field along B₀, which is what spins in MRI feel.
  const gw = Math.ceil(w / CELL), gh = Math.ceil(h / CELL);
  shade.width = gw; shade.height = gh;
  const img = shadeCtx.createImageData(gw, gh);
  const base = [247, 247, 244], hot = [194, 65, 12], cold = [29, 111, 184];
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const d = field((i + 0.5) * CELL, (j + 0.5) * CELL)[0] - 1;
    const t = Math.tanh(Math.abs(d) * 4) * 0.85, to = d > 0 ? hot : cold;
    const o = 4 * (j * gw + i);
    for (let c = 0; c < 3; c++) img.data[o + c] = base[c] + (to[c] - base[c]) * t;
    img.data[o + 3] = 255;
  }
  shadeCtx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(shade, 0, 0, gw * CELL, gh * CELL);

  // Field lines, seeded evenly where the field enters on the left.
  ctx.strokeStyle = '#1f2933a0';
  ctx.lineWidth = 1.2;
  const gap = Math.max(12, Math.min(22, h / 36)), step = 2;
  for (let y0 = gap / 2; y0 < h; y0 += gap) {
    let x = 0, y = y0;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let n = 0; n < 4 * (w + h) && x <= w && y >= -gap && y <= h + gap; n++) {
      let [bx, by] = field(x, y), m = Math.hypot(bx, by) || 1;
      const mx = x + bx / m * step / 2, my = y + by / m * step / 2;
      [bx, by] = field(mx, my); m = Math.hypot(bx, by) || 1;
      x += bx / m * step; y += by / m * step;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // B₀ arrow.
  const ax = w - 80, ay = 34;
  ctx.strokeStyle = ctx.fillStyle = '#1f2933';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + 48, ay); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(ax + 56, ay); ctx.lineTo(ax + 44, ay - 6); ctx.lineTo(ax + 44, ay + 6); ctx.fill();
  ctx.font = 'italic 600 15px system-ui, sans-serif';
  ctx.fillText('B₀', ax + 14, ay - 9);

  for (const p of particles) {
    ctx.beginPath(); ctx.arc(p.x * w, p.y * h, radius, 0, 2 * Math.PI);
    ctx.fillStyle = p.sign > 0 ? PARA : '#ffffff';
    ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = p.sign > 0 ? '#ffffff' : DIA; ctx.stroke();
    if (p.sign > 0) { ctx.lineWidth = 1.5; ctx.strokeStyle = PARA; ctx.beginPath(); ctx.arc(p.x * w, p.y * h, radius + 2, 0, 2 * Math.PI); ctx.stroke(); }
  }
  canvas.dataset.ready = '';
}

function resize() {
  const dpr = devicePixelRatio || 1;
  w = canvas.clientWidth; h = canvas.clientHeight;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  radius = Math.max(12, Math.min(36, Math.min(w, h) * 0.05));
  draw();
}

/** @param {PointerEvent} e */
const at = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
/** @param {number} x @param {number} y */
const hit = (x, y) => [...particles].reverse().find(p => Math.hypot(p.x * w - x, p.y * h - y) <= radius + 4);

/** @type {{ p: Particle, dx: number, dy: number, moved: boolean, added: boolean } | null} */
let drag = null;
let pending = 0;
const redraw = () => { if (!pending) pending = requestAnimationFrame(() => { pending = 0; draw(); }); };

canvas.addEventListener('pointerdown', e => {
  const [x, y] = at(e);
  let p = hit(x, y), added = false;
  if (!p) {
    const kind = /** @type {HTMLInputElement} */ (document.querySelector('input[name="kind"]:checked'));
    p = { x: x / w, y: y / h, sign: +kind.value };
    particles.push(p); added = true; redraw();
  }
  drag = { p, dx: p.x * w - x, dy: p.y * h - y, moved: false, added };
  canvas.setPointerCapture(e.pointerId);
  canvas.classList.add('dragging');
});
canvas.addEventListener('pointermove', e => {
  const [x, y] = at(e);
  if (!drag) { canvas.classList.toggle('over', !!hit(x, y)); return; }
  drag.moved = true;
  drag.p.x = (x + drag.dx) / w; drag.p.y = (y + drag.dy) / h;
  redraw();
});
canvas.addEventListener('pointerup', e => {
  if (!drag) return;
  const [x, y] = at(e), { p, moved, added } = drag;
  if (x < -4 || y < -4 || x > w + 4 || y > h + 4) particles = particles.filter(q => q !== p);
  else if (!moved && !added) p.sign = -p.sign;
  drag = null;
  canvas.classList.remove('dragging');
  redraw();
  observe({ effort: 0.3 });
});
canvas.addEventListener('pointercancel', () => { drag = null; canvas.classList.remove('dragging'); });

strength.addEventListener('input', () => { redraw(); observe({ effort: 0.3 }); });
reset.addEventListener('click', () => { particles = start(); strength.value = '0.6'; redraw(); });

particles = start();
new ResizeObserver(resize).observe(canvas);
