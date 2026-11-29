// Slice SVGs from the atlas, rebuilt into the page path by path: only <path>
// elements with a known data-region and their `d` survive, so nothing else from
// the file reaches the DOM. Adds a locator inset that shows where the slice lies.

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
