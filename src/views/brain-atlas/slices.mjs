// Slice SVGs from the atlas, rebuilt into the page path by path: only <path>
// elements with a known data-region and their `d` survive, so nothing else from
// the file reaches the DOM. Adds a locator inset that shows where the slice lies.

import { trackGestures } from './gestures.mjs';

const NS = 'http://www.w3.org/2000/svg';
const ORIENTATION = {
  coronal: { left: 'R', right: 'L', top: 'S', bottom: 'I', name: 'Coronal slice, seen from the front' },
  axial: { left: 'R', right: 'L', top: 'A', bottom: 'P', name: 'Axial slice, seen from below' },
  sagittal: { left: 'A', right: 'P', top: 'S', bottom: 'I', name: 'Sagittal slice, seen from the left' },
};

/**
 * @typedef {{ width: number, height: number, slices: { file: string, pos: number, at: number }[],
 *   locator: { view: string, width: number, height: number, d: string, line: 'vertical' | 'horizontal' } }} Axis
 * @typedef {{ axes: Record<string, Axis> }} SliceIndex
 */

/** @param {string} tag @param {Record<string, string>} [attrs] */
function el(tag, attrs = {}) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

/**
 * Renders one slice into `container`.
 * @param {HTMLElement} container @param {string} svgText @param {SliceIndex} index @param {string} axis @param {number} slice
 * @param {{ known: Set<string>, highlight?: string[], contrast?: string[], pickable?: boolean, onPick?: (region: string) => void,
 *   expand: (id: string) => string[], family: (id: string) => string }} options
 */
export function renderSlice(container, svgText, index, axis, slice, { known, highlight = [], contrast = [], pickable = false, onPick, expand, family }) {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const source = doc.documentElement;
  const info = index.axes[axis];
  const svg = el('svg', { viewBox: `0 0 ${info.width} ${info.height}`, 'fill-rule': 'evenodd', class: 'slice', role: 'img',
    'aria-label': ORIENTATION[/** @type {keyof typeof ORIENTATION} */ (axis)].name });
  const hi = new Set(highlight.flatMap(expand));
  const co = new Set(contrast.flatMap(expand));
  for (const path of source.querySelectorAll('path')) {
    const region = path.getAttribute('data-region') ?? '';
    const d = path.getAttribute('d') ?? '';
    if (!d || !(region === 'tissue' || known.has(region))) continue;
    const node = el('path', { d, 'data-region': region });
    if (region === 'tissue') node.classList.add('tissue');
    else node.classList.add('part', `f-${family(region)}`);
    if (hi.has(region)) node.classList.add('target');
    if (co.has(region)) node.classList.add('contrast');
    if (pickable && region !== 'tissue') node.classList.add('pick');
    svg.append(node);
  }
  if (pickable && onPick) {
    svg.addEventListener('click', event => {
      const target = /** @type {Element} */ (event.target);
      const region = target.getAttribute?.('data-region');
      if (region && region !== 'tissue') onPick(region);
    });
  }
  const o = ORIENTATION[/** @type {keyof typeof ORIENTATION} */ (axis)];
  const frame = document.createElement('div');
  frame.className = 'slice-frame';
  for (const [where, text] of [['left', o.left], ['right', o.right], ['top', o.top], ['bottom', o.bottom]]) {
    const tag = document.createElement('span');
    tag.className = `orient ${where}`;
    tag.textContent = text;
    frame.append(tag);
  }
  frame.append(svg, locator(info, slice));
  container.replaceChildren(frame);
}

/** Small outline of the brain from another side, with a line where the slice cuts. @param {Axis} info @param {number} slice */
function locator(info, slice) {
  const { locator: loc } = info;
  const svg = el('svg', { viewBox: `0 0 ${loc.width} ${loc.height}`, class: 'locator', 'aria-hidden': 'true' });
  svg.append(el('path', { d: loc.d, class: 'outline', 'fill-rule': 'evenodd' }));
  const at = info.slices[slice]?.at ?? 0;
  svg.append(loc.line === 'vertical'
    ? el('line', { x1: String(at), x2: String(at), y1: '0', y2: String(loc.height), class: 'cut' })
    : el('line', { y1: String(at), y2: String(at), x1: '0', x2: String(loc.width), class: 'cut' }));
  return svg;
}

/** How far a slice zooms in. */
const SLICE_ZOOM_MAX = 6;

/**
 * Pinch, wheel and drag zoom and pan for whichever slice `container` shows,
 * by a CSS transform on its SVG, so clicks still land on the right region.
 * The slice always covers its own box: it never zooms out past its fitted
 * size nor pans off it.
 * @param {HTMLElement} container @param {{ onChange?: () => void, onStart?: () => void }} [options]
 */
export function createSliceZoom(container, { onChange, onStart } = {}) {
  let scale = 1;
  let tx = 0;
  let ty = 0;
  const svg = () => /** @type {SVGSVGElement | null} */ (container.querySelector('svg.slice'));
  /** The SVG's box before the transform, in client px. */
  const box = () => {
    const node = svg();
    if (!node) return null;
    const r = node.getBoundingClientRect();
    return { left: r.left - tx, top: r.top - ty, width: r.width / scale, height: r.height / scale };
  };
  const apply = () => {
    const node = svg();
    const b = box();
    if (!node || !b) return;
    tx = Math.min(0, Math.max(b.width * (1 - scale), tx));
    ty = Math.min(0, Math.max(b.height * (1 - scale), ty));
    node.style.transformOrigin = '0 0';
    node.style.transform = scale === 1 ? '' : `translate(${tx}px, ${ty}px) scale(${scale})`;
    onChange?.();
  };
  /** Zooms by `factor` keeping the client point (x, y) still; the box centre by default. @param {number} factor @param {number} [x] @param {number} [y] */
  const zoom = (factor, x, y) => {
    const b = box();
    if (!b) return;
    const next = Math.min(SLICE_ZOOM_MAX, Math.max(1, scale * factor));
    const px = (x ?? b.left + b.width / 2) - b.left;
    const py = (y ?? b.top + b.height / 2) - b.top;
    tx = px - (px - tx) * next / scale;
    ty = py - (py - ty) * next / scale;
    scale = next;
    apply();
  };
  const pan = (/** @type {number} */ dx, /** @type {number} */ dy) => {
    if (scale === 1) return;
    tx += dx;
    ty += dy;
    apply();
  };
  const reset = () => { scale = 1; tx = 0; ty = 0; apply(); };
  // Picks stay with the slice's own click handler; a drag's click is swallowed.
  trackGestures(container, {
    start: onStart, drag: pan, pan, zoom, doubleTap: reset,
    // A tap on a region picks it, so two quick taps there are two picks, not a reset.
    tap: (x, y) => Boolean(document.elementFromPoint(x, y)?.closest('.part.pick')),
  });
  return { zoom, reset };
}
