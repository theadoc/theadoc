/**
 * The eigenvector tab: the students seen from above, hours against cups. The learner turns a direction v; the
 * students' shadows on it show their spread vᵀGv. The widest and thinnest directions are G's eigenvectors, the spreads
 * along them its eigenvalues, and only along them does G·v point the same way as v.
 */
import { COLORS, N, store } from './model.js';

/** Stage: 50 px per unit around (250, 250). */
const S = 50;
/** @param {number} x */
const px = x => 250 + x * S;
/** @param {number} y */
const py = y => 250 - y * S;
/** Length of the turnable arrow, in units. */
const ARM = 3.8;
/** Degrees within which a turned arrow snaps onto an eigenvector. */
const SNAP = 4;
/** Spread chart: θ from 0° to 180° across X0..X1, spread from 0 at Y0 up to the chart's top at Y1. */
const X0 = 34, X1 = 240, Y0 = 102, Y1 = 12;

const SVG = 'http://www.w3.org/2000/svg';
/** @param {Element} parent @param {string} tag @param {Record<string, string | number>} [attributes] */
function add(parent, tag, attributes = {}) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  parent.append(node);
  return node;
}

/** @param {number} degrees */
const unit = degrees => [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
/** The direction of a vector as an angle in [0°, 180°). @param {number[]} v */
const angleOf = v => (((Math.atan2(v[1], v[0]) * 180) / Math.PI) % 180 + 180) % 180;
/** @param {number} a @param {number} b */
const apart = (a, b) => { const d = Math.abs(a - b) % 180; return Math.min(d, 180 - d); };

/**
 * @param {{ stage: SVGSVGElement, chart: SVGSVGElement, matrix: HTMLElement, lambdas: HTMLElement, showProduct: HTMLInputElement, onTurn: () => void }} parts
 */
export function createSpread({ stage, chart, matrix, lambdas, showProduct, onTurn }) {
  let theta = 25;

  // ── Stage ──
  const grid = add(stage, 'g', { class: 'grid' });
  for (let t = -4; t <= 4; t++) {
    add(grid, 'path', { d: `M${px(t)} ${py(-4.6)}V${py(4.6)}M${px(-4.6)} ${py(t)}H${px(4.6)}`, class: t === 0 ? 'zero' : '' });
  }
  add(grid, 'text', { x: px(4.6), y: py(0) + 18, 'text-anchor': 'end', class: 'name' }).textContent = 'hours studied →';
  add(grid, 'text', { x: px(0) + 8, y: py(4.6) + 4, class: 'name' }).textContent = '↑ cups of coffee';
  const ellipse = add(stage, 'ellipse', { class: 'cloud' });
  const band = add(stage, 'line', { class: 'band' });
  const line = add(stage, 'line', { class: 'direction' });
  const drops = add(stage, 'g', { class: 'drops' });
  const dots = add(stage, 'g', { class: 'students' });
  const feet = add(stage, 'g', { class: 'feet' });
  const eigenArrows = COLORS.map(color => add(stage, 'line', { class: 'eigen', stroke: color, 'marker-end': `url(#tip-${color.slice(1)})` }));
  const eigenLabels = COLORS.map(color => add(stage, 'text', { class: 'eigen-label', fill: color }));
  const defs = add(stage, 'defs');
  for (const color of [...COLORS, '#2c4bb5', '#52606d']) {
    const marker = add(defs, 'marker', { id: `tip-${color.slice(1)}`, viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 4, markerHeight: 4, orient: 'auto-start-reverse' });
    add(marker, 'path', { d: 'M0 0L10 5L0 10z', fill: color });
  }
  const product = add(stage, 'line', { class: 'product', 'marker-end': 'url(#tip-52606d)' });
  const productLabel = add(stage, 'text', { class: 'product-label' });
  const arrow = add(stage, 'line', { class: 'arrow', 'marker-end': 'url(#tip-2c4bb5)' });
  const knob = add(stage, 'circle', { class: 'knob', r: 11, tabindex: 0, role: 'slider', 'aria-label': 'Direction of the blue arrow: arrow keys turn it' });
  const readout = add(stage, 'text', { class: 'readout' });

  // ── Chart: spread for every direction ──
  const chartGuides = add(chart, 'g');
  const curve = add(chart, 'path', { class: 'curve' });
  const chartEigen = COLORS.map(color => add(chart, 'circle', { r: 4, fill: color }));
  const chartDot = add(chart, 'circle', { class: 'now', r: 5 });

  /** @param {number[]} v */
  const spreadAlong = v => {
    const [a, b, d] = store.fit.gram;
    return a * v[0] * v[0] + 2 * b * v[0] * v[1] + d * v[1] * v[1];
  };
  const top = () => Math.max(store.fit.eigen[0] * 1.12, 1);
  /** @param {number} degrees */
  const cx = degrees => X0 + (degrees / 180) * (X1 - X0);
  /** @param {number} s */
  const cy = s => Y0 - (s / top()) * (Y0 - Y1);

  function refit() {
    const { data, x2, fit } = store;
    const [m1, m2] = fit.means;
    dots.replaceChildren();
    data.x1.forEach((h, i) => add(dots, 'circle', { cx: px(h), cy: py(x2[i]), r: 5 }));
    const half = fit.eigen.map(l => 2 * Math.sqrt(l / N) * S);
    ellipse.setAttribute('rx', String(Math.max(half[0], 0.5)));
    ellipse.setAttribute('ry', String(Math.max(half[1], 0.5)));
    ellipse.setAttribute('transform', `translate(${px(m1)} ${py(m2)}) rotate(${-angleOf(fit.axes[0])})`);
    fit.axes.forEach((v, i) => {
      const length = half[i] / S;
      eigenArrows[i].setAttribute('x1', String(px(m1)));
      eigenArrows[i].setAttribute('y1', String(py(m2)));
      eigenArrows[i].setAttribute('x2', String(px(m1 + length * v[0])));
      eigenArrows[i].setAttribute('y2', String(py(m2 + length * v[1])));
      eigenArrows[i].style.visibility = length > 0.25 ? '' : 'hidden';
      eigenLabels[i].setAttribute('x', String(px(m1 + (length + 0.35) * v[0]) - 14));
      eigenLabels[i].setAttribute('y', String(py(m2 + (length + 0.35) * v[1]) + 5));
      eigenLabels[i].textContent = `λ${i ? '₂' : '₁'} = ${Math.round(fit.eigen[i])}`;
    });
    lambdas.innerHTML = fit.eigen.map((l, i) =>
      `<span style="color:${COLORS[i]}">λ${i ? '₂' : '₁'} = ${Math.round(l)}</span>`).join('');
    const [a, b, d] = fit.gram.map(v => Math.round(v));
    matrix.innerHTML = `<tr><th></th><th>hours</th><th>cups</th></tr><tr><th>hours</th><td>${a}</td><td>${b}</td></tr><tr><th>cups</th><td>${b}</td><td>${d}</td></tr>`;

    chartGuides.innerHTML = [0, 45, 90, 135, 180].map(t =>
      `<path d="M${cx(t)} ${Y0}v4"/><text x="${cx(t)}" y="${Y0 + 15}" text-anchor="middle">${t}°</text>`,
    ).join('') + `<path d="M${X0} ${Y0}H${X1}M${X0} ${Y0}V${Y1}"/>` +
      fit.eigen.map((l, i) => `<path class="guide" stroke="${COLORS[i]}" d="M${X0} ${cy(l)}H${X1}"/><text x="${X0 - 4}" y="${cy(l) + 4}" text-anchor="end" fill="${COLORS[i]}">λ${i ? '₂' : '₁'}</text>`).join('');
    const points = [];
    for (let t = 0; t <= 180; t += 2) points.push(`${cx(t).toFixed(1)} ${cy(spreadAlong(unit(t))).toFixed(1)}`);
    curve.setAttribute('d', `M${points.join('L')}`);
    fit.axes.forEach((v, i) => {
      chartEigen[i].setAttribute('cx', String(cx(angleOf(v))));
      chartEigen[i].setAttribute('cy', String(cy(fit.eigen[i])));
    });
    place();
  }

  function place() {
    const { data, x2, fit } = store;
    const [m1, m2] = fit.means;
    const v = unit(theta);
    const spread = spreadAlong(v);
    line.setAttribute('x1', String(px(m1 - 4.8 * v[0])));
    line.setAttribute('y1', String(py(m2 - 4.8 * v[1])));
    line.setAttribute('x2', String(px(m1 + 4.8 * v[0])));
    line.setAttribute('y2', String(py(m2 + 4.8 * v[1])));
    const width = 2 * Math.sqrt(spread / N);
    band.setAttribute('x1', String(px(m1 - width * v[0])));
    band.setAttribute('y1', String(py(m2 - width * v[1])));
    band.setAttribute('x2', String(px(m1 + width * v[0])));
    band.setAttribute('y2', String(py(m2 + width * v[1])));
    drops.replaceChildren();
    feet.replaceChildren();
    data.x1.forEach((h, i) => {
      const along = (h - m1) * v[0] + (x2[i] - m2) * v[1];
      const foot = [m1 + along * v[0], m2 + along * v[1]];
      add(drops, 'line', { x1: px(h), y1: py(x2[i]), x2: px(foot[0]), y2: py(foot[1]) });
      add(feet, 'circle', { cx: px(foot[0]), cy: py(foot[1]), r: 3 });
    });
    const tip = [m1 + ARM * v[0], m2 + ARM * v[1]];
    arrow.setAttribute('x1', String(px(m1)));
    arrow.setAttribute('y1', String(py(m2)));
    arrow.setAttribute('x2', String(px(tip[0])));
    arrow.setAttribute('y2', String(py(tip[1])));
    knob.setAttribute('cx', String(px(tip[0])));
    knob.setAttribute('cy', String(py(tip[1])));
    knob.setAttribute('aria-valuetext', `${Math.round(theta % 180)}°, spread ${Math.round(spread)}`);

    const which = fit.axes.findIndex(axis => apart(angleOf(axis), theta) < 0.5);
    readout.textContent = which < 0 ? `spread ${Math.round(spread)}` : `spread ${Math.round(spread)} = λ${which ? '₂' : '₁'}: an eigenvector`;
    readout.setAttribute('fill', which < 0 ? '#2c4bb5' : COLORS[which]);
    const outward = [m1 + (ARM + 0.6) * v[0], m2 + (ARM + 0.6) * v[1]];
    // Beside the knob, growing away from the nearer edge.
    const x = px(outward[0]);
    readout.setAttribute('x', String(Math.min(490, Math.max(10, x))));
    readout.setAttribute('y', String(Math.min(485, Math.max(20, py(outward[1]) + (Math.abs(v[0]) < 0.5 ? 0 : -18)))));
    readout.setAttribute('text-anchor', x > 330 ? 'end' : x < 170 ? 'start' : 'middle');

    // G·v, scaled so that the largest eigenvalue would draw it as long as v.
    const [a, b, d] = fit.gram;
    const scale = ARM / Math.max(fit.eigen[0], 1e-9);
    const gv = [(a * v[0] + b * v[1]) * scale, (b * v[0] + d * v[1]) * scale];
    product.setAttribute('x1', String(px(m1)));
    product.setAttribute('y1', String(py(m2)));
    product.setAttribute('x2', String(px(m1 + gv[0])));
    product.setAttribute('y2', String(py(m2 + gv[1])));
    productLabel.setAttribute('x', String(px(m1 + gv[0] * 1.12) - 8));
    productLabel.setAttribute('y', String(py(m2 + gv[1] * 1.12) + 4));
    productLabel.textContent = 'G·v';
    product.style.display = productLabel.style.display = showProduct.checked ? '' : 'none';

    chartDot.setAttribute('cx', String(cx(theta % 180)));
    chartDot.setAttribute('cy', String(cy(spread)));
  }

  /** @param {number} degrees */
  function turn(degrees) {
    theta = ((degrees % 360) + 360) % 360;
    for (const axis of store.fit.axes) {
      for (const candidate of [angleOf(axis), angleOf(axis) + 180]) {
        const d = Math.abs(candidate - theta) % 360;
        if (Math.min(d, 360 - d) < SNAP) theta = candidate;
      }
    }
    place();
    onTurn();
  }

  /** @param {SVGSVGElement} svg @param {PointerEvent} event */
  const local = (svg, event) => {
    const matrix = svg.getScreenCTM();
    return matrix ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()) : null;
  };
  /** @param {SVGSVGElement} svg @param {(event: PointerEvent) => void} pick */
  const draggable = (svg, pick) => {
    svg.addEventListener('pointerdown', event => { svg.setPointerCapture(event.pointerId); knob.focus(); pick(event); });
    svg.addEventListener('pointermove', event => { if (svg.hasPointerCapture(event.pointerId)) pick(event); });
  };
  draggable(stage, event => {
    const point = local(stage, event);
    if (!point) return;
    const [m1, m2] = store.fit.means;
    const dx = (point.x - px(m1)) / S, dy = (py(m2) - point.y) / S;
    if (Math.hypot(dx, dy) > 0.3) turn((Math.atan2(dy, dx) * 180) / Math.PI);
  });
  draggable(chart, event => {
    const point = local(chart, event);
    if (point) turn(Math.max(0, Math.min(179.9, ((point.x - X0) / (X1 - X0)) * 180)));
  });
  knob.addEventListener('keydown', event => {
    const step = { ArrowLeft: 2, ArrowUp: 2, ArrowRight: -2, ArrowDown: -2 }[/** @type {KeyboardEvent} */ (event).key];
    if (step === undefined) return;
    event.preventDefault();
    theta = ((theta + step * (/** @type {KeyboardEvent} */ (event).shiftKey ? 5 : 1)) % 360 + 360) % 360;
    place();
    onTurn();
  });
  showProduct.addEventListener('change', place);

  return { refit };
}
