/** @param {string} id */
function element(id) {
  return /** @type {Element} */ (document.querySelector('#' + id));
}

const stretch = /** @type {HTMLInputElement} */ (document.querySelector('#stretch'));
const angle = /** @type {HTMLInputElement} */ (document.querySelector('#angle'));
const radians = Math.PI / 180;

function draw() {
  const t = stretch.valueAsNumber / 100;
  const direction = angle.valueAsNumber;
  const long = 1 + .65 * t;
  const short = 1 - .5 * t;
  // Resolve the arrow along the sheet's two principal directions.
  const relative = (direction - 30) * radians;
  const u = long * Math.cos(relative);
  const v = short * Math.sin(relative);
  const heading = 30 + Math.atan2(v, u) / radians;
  const length = 72 * Math.hypot(u, v);
  element('sheet').setAttribute('transform', `rotate(30) scale(${long} ${short}) rotate(-30)`);
  element('before').setAttribute('transform', `rotate(${direction})`);
  element('after').setAttribute('transform', `rotate(${heading})`);
  element('shaft').setAttribute('x2', String(length - 6));
  element('tip').setAttribute('transform', `translate(${length} 0)`);
  element('amount').textContent = stretch.value + '%';
  element('degrees').textContent = direction + '°';
  let message = 'The arrow turns away from its original line.';
  if (t === 0) message = 'At zero stretch, every arrow stays in place.';
  else if (direction === 30 || direction === 120) {
    message = `Eigenvector! Same line, ${(length / 72).toFixed(2)}× its original length.`;
  }
  element('feedback').textContent = message;
  element('diagram-state').textContent = `Original angle ${direction}°. Stretched angle ${heading.toFixed(1)}°. ${message}`;
}
stretch.addEventListener('input', draw);
angle.addEventListener('input', draw);
element('align').addEventListener('click', () => {
  angle.value = angle.value === '30' ? '120' : '30';
  if (stretch.valueAsNumber === 0) stretch.value = '100';
  draw();
});
draw();
