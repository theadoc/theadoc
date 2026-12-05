const strength = /** @type {HTMLInputElement} */ (document.querySelector('#strength'));
const tesla = /** @type {HTMLOutputElement} */ (document.querySelector('#tesla'));
const result = /** @type {HTMLElement} */ (document.querySelector('#result'));
let right = true;

/** Draw schematic dipole loops from the north side back to the south side.
 * @param {boolean} bar @param {boolean} pointsRight */
function draw(bar, pointsRight) {
  const svg = document.querySelector(bar ? '#magnet' : '#proton');
  if (!svg) return;
  const half = bar ? 45 : 17;
  const direction = pointsRight ? 'right' : 'left';
  svg.setAttribute('aria-label', (bar ? 'Bar magnet' : 'Proton') + ' with magnetic moment pointing ' + direction + '. Field lines leave that side and loop back on the other side.');
  let loops = '';
  for (const height of [36, 61, 89]) {
    const reach = half + height * 1.05;
    for (const side of [-1, 1]) {
      loops += `<g transform="scale(1 ${side})">
        <path d="M ${half - 8} 4 C ${reach} 5 ${reach} ${height} 0 ${height} S ${-reach} 5 ${8 - half} 4" fill="none" stroke="#76c1b4" stroke-width="1.5"/>
        <path d="M -5 ${height} l 8 -3 v 6 Z" fill="#86d6c6"/>
      </g>`;
    }
  }
  const body = bar
    ? `<rect x="-45" y="-13" width="90" height="26" rx="3" fill="#b5d7e3"/><path d="M0 -13 H42 Q45 -13 45 -10 V10 Q45 13 42 13 H0Z" fill="#f2a28a"/>
       <g fill="#203638" font-size="16" font-weight="700" text-anchor="middle"><text x="-28" y="6">S</text><text x="28" y="6">N</text></g>`
    : '<circle r="19" fill="#dae7dd"/><path d="M-7 0 H7 M0 -7 V7" stroke="#254b4b" stroke-width="3"/>';
  svg.innerHTML = `<g transform="scale(${pointsRight ? 1 : -1} 1)">${loops}${body}
    <path d="M-20 23 H17 V19 L26 23 L17 27 V23" stroke="#f3c470" stroke-width="2.5" fill="#f3c470"/>
  </g>`;
}

function update() {
  const field = strength.valueAsNumber;
  tesla.value = field.toFixed(1) + ' T';
  strength.setAttribute('aria-valuetext', field.toFixed(1) + ' tesla');
  const direction = right ? 'right' : 'left';
  // The energy difference is twice the proton magnetic moment times B.
  const gap = (2 * 1.41060679545 * field).toFixed(2);
  result.textContent = field === 0
    ? `The moment points ${direction}. With the applied field off, both spin states have the same energy. The proton still has its own field.`
    : `The applied field points right (→). The moment points ${direction}, ${right ? 'along' : 'against'} the field, so the proton occupies the ${right ? 'lower' : 'higher'} energy state. The gap between states is ${gap} × 10⁻²⁶ J.`;
}

document.querySelector('#flip')?.addEventListener('click', () => {
  right = !right;
  draw(false, right);
  update();
});
strength.addEventListener('input', update);
draw(true, true);
draw(false, right);
update();
document.querySelector('#dipoles')?.setAttribute('data-ready', '');
