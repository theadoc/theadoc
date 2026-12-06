const magnet = /** @type {SVGSVGElement} */ (document.querySelector('#magnet'));
const proton = /** @type {SVGSVGElement} */ (document.querySelector('#proton'));
const reading = /** @type {HTMLOutputElement} */ (document.querySelector('#reading'));
let probe = { x: 90, y: 0 };
let spin = 1;

// Unit field direction. Model the bar with two opposite pole strengths
// and the proton with a point dipole. Only sample outside each source.
/** @param {boolean} bar @param {number} x @param {number} y */
function direction(bar, x, y) {
  let bx, by;
  if (bar) {
    const n = Math.hypot(x - 34, y) ** -3;
    const s = Math.hypot(x + 34, y) ** -3;
    bx = (x - 34) * n - (x + 34) * s;
    by = y * (n - s);
  } else {
    bx = 2 * x * x - y * y;
    by = 3 * x * y;
  }
  const length = Math.hypot(bx, by);
  return { x: bx / length, y: by / length };
}

/** @param {boolean} bar @param {number} x @param {number} y */
function inside(bar, x, y) {
  return bar ? Math.abs(x) <= 42 && Math.abs(y) <= 12 : Math.hypot(x, y) <= 14;
}

/** Trace one quadrant back from the equator. Reflections give the other three.
 * @param {boolean} bar @param {number} height */
function loop(bar, height) {
  let x = 0, y = height;
  let path = 'M0 ' + height;
  for (let i = 0; i < 400 && !inside(bar, x, y); i++) {
    const d = direction(bar, x, y);
    const mid = direction(bar, x - d.x / 2, y - d.y / 2);
    x -= mid.x;
    y -= mid.y;
    path += ' L' + x.toFixed(1) + ' ' + y.toFixed(1);
  }
  return path;
}

/** @param {SVGSVGElement} svg @param {boolean} bar */
function build(svg, bar) {
  let lines = '';
  for (const height of [27, 49, 73, 99, 145, 212]) {
    const path = loop(bar, height);
    for (const sy of [-1, 1]) {
      lines += `<g transform="scale(1 ${sy})"><path d="${path}"/><path transform="scale(-1 1)" d="${path}"/>
        <path d="M4 ${height-2.6} l-6 2.6 6 2.6" /></g>`;
    }
  }
  const body = bar
    ? '<rect x="-42" y="-12" width="84" height="24" rx="3" fill="#b5d7e3"/><path d="M0 -12 H39 Q42 -12 42 -9 V9 Q42 12 39 12 H0Z" fill="#f2a28a"/><g fill="#203638" font-size="15" font-weight="700" text-anchor="middle"><text x="-28" y="5">S</text><text x="28" y="5">N</text></g>'
    : '<circle r="14" fill="#dae7dd"/><path d="M-7 0 H7 M2 -5 L8 0 L2 5" fill="none" stroke="#254b4b" stroke-width="2.5"/>';
  svg.innerHTML = `<g class="source"><g fill="none" stroke="#71b4a9" stroke-width="1.1">${lines}</g>${body}</g>
    <g class="compass"><circle r="13" fill="#19383d" stroke="#f4e3be" stroke-width="1.3"/>
    <path d="M-11 0 L0 -3.8 V3.8Z" fill="#adbfc2"/><path d="M11 0 L0 -3.8 V3.8Z" fill="#ffc15a"/><circle r="1.7" fill="#fff2d6"/></g>`;
}

/** @param {SVGSVGElement} svg @param {boolean} bar */
function pointNeedle(svg, bar) {
  const needle = /** @type {SVGGElement} */ (svg.querySelector('.compass'));
  const {x, y} = probe;
  const hidden = inside(bar, x, y);
  needle.style.display = hidden ? 'none' : '';
  if (hidden) return 'inside the source';
  const d = direction(bar, x, y);
  const sign = bar ? 1 : spin;
  const angle = Math.atan2(sign * d.y, sign * d.x) * 180 / Math.PI;
  needle.setAttribute('transform', `translate(${x} ${y}) rotate(${angle})`);
  return ['right', 'down-right', 'down', 'down-left', 'left', 'up-left', 'up', 'up-right'][(Math.round(angle / 45) + 8) % 8];
}

/** @param {number} x @param {number} y */
function move(x, y) {
  probe = { x: Math.max(-136, Math.min(136, x)), y: Math.max(-94, Math.min(94, y)) };
  reading.value = `Magnet compass: ${pointNeedle(magnet, true)}. Proton compass: ${pointNeedle(proton, false)}.`;
}

for (const svg of [magnet, proton]) {
  build(svg, svg === magnet);
  /** @param {PointerEvent} event */
  function locate(event) {
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    move(p.x, p.y);
  }
  svg.addEventListener('pointerdown', event => {
    svg.setPointerCapture(event.pointerId);
    locate(event);
  });
  svg.addEventListener('pointermove', event => {
    if (svg.hasPointerCapture(event.pointerId) || event.pointerType === 'mouse') locate(event);
  });
  svg.addEventListener('keydown', event => {
    const step = 8;
    switch (event.key) {
      case 'ArrowLeft': move(probe.x - step, probe.y); break;
      case 'ArrowRight': move(probe.x + step, probe.y); break;
      case 'ArrowUp': move(probe.x, probe.y - step); break;
      case 'ArrowDown': move(probe.x, probe.y + step); break;
      default: return;
    }
    event.preventDefault();
  });
}

document.querySelector('#flip')?.addEventListener('click', () => {
  spin *= -1;
  proton.querySelector('.source')?.setAttribute('transform', `scale(${spin} 1)`);
  move(probe.x, probe.y);
});
move(probe.x, probe.y);
document.querySelector('#dipoles')?.setAttribute('data-ready', '');
