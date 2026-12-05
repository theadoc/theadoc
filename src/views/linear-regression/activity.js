/** @param {string} id */
const el = id => /** @type {HTMLElement} */ (document.getElementById(id));
const slope = /** @type {HTMLInputElement} */ (el('slope'));
const intercept = /** @type {HTMLInputElement} */ (el('intercept'));
const xs = [-4, -3, -2, -1, 0, 1, 2, 3, 4];
const sumXX = xs.reduce((sum, x) => sum + x * x, 0);
/** @type {number[]} */
let ys = [];
let minimum = 0;

/** @param {number} x */
const px = x => 210 + x * 44;
/** @param {number} y */
const py = y => 164 - y * 15;

el('grid').innerHTML = xs.map(x =>
  `<path class="${x === 0 ? 'axis' : ''}" d="M${px(x)} 14v300"/><text text-anchor="middle" x="${px(x)}" y="330">${x}</text>`
).join('') + [-8,-4,0,4,8].map(y =>
  `<path class="${y === 0 ? 'axis' : ''}" d="M25 ${py(y)}h370"/><text x="20" y="${py(y)+4}" text-anchor="end">${y}</text>`
).join('') + '<text x="405" y="330">x</text><text x="8" y="17">y</text>';

function render() {
  const m = slope.valueAsNumber;
  const b = intercept.valueAsNumber;
  el('slope-value').textContent = m.toFixed(2);
  el('intercept-value').textContent = b.toFixed(2);
  el('equation').textContent = `y = ${m.toFixed(2).replace('-', '−')}x ${b < 0 ? '−' : '+'} ${Math.abs(b).toFixed(2)}`;
  el('line').setAttribute('d', `M${px(-4.2)} ${py(b - 4.2*m)} L${px(4.2)} ${py(b + 4.2*m)}`);
  let total = 0;
  el('squares').innerHTML = xs.map((x, i) => {
    const predicted = m*x + b;
    const residual = ys[i] - predicted;
    total += residual * residual;
    const side = Math.abs(py(ys[i]) - py(predicted));
    return `<rect x="${px(x) - (x > 0 ? side : 0)}" y="${Math.min(py(ys[i]), py(predicted))}" width="${side}" height="${side}"/>`;
  }).join('');
  const gap = Math.max(0, total - minimum);
  el('total').textContent = total.toFixed(2);
  el('gap').textContent = gap < 1e-8 ? 'Minimum reached!' : `${gap.toFixed(2)} above minimum`;
}

function newPoints() {
  const m = (Math.random() < .5 ? -1 : 1) * (8 + Math.floor(Math.random()*13)) / 20;
  const b = (Math.floor(Math.random()*61) - 30) / 20;
  const noise = xs.map(() => (Math.random() - .5) * 3);
  // Remove the noise's mean and slope so the best line lands on slider steps.
  const mean = noise.reduce((a, v) => a + v, 0) / xs.length;
  const tilt = noise.reduce((a, v, i) => a + xs[i]*v, 0) / sumXX;
  const residuals = noise.map((v, i) => v - mean - tilt*xs[i]);
  minimum = residuals.reduce((sum, r) => sum + r*r, 0);
  ys = xs.map((x, i) => m*x + b + residuals[i]);
  el('points').innerHTML = xs.map((x, i) => `<circle cx="${px(x)}" cy="${py(ys[i])}" r="4.5"/>`).join('');
  slope.value = intercept.value = '0';
  render();
}

slope.addEventListener('input', render);
intercept.addEventListener('input', render);
el('new').addEventListener('click', newPoints);
newPoints();
