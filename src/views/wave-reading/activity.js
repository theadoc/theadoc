import { context, historyReady, progress, rememberTags } from 'theadoc';

const skills = [
  { key: 'amplitude', prompt: 'What is the amplitude?', levels: [[1, 2, 3], [0.5, 1, 1.5, 2, 2.5, 3]], options: [0.5, 1, 1.5, 2, 2.5, 3] },
  { key: 'frequency', prompt: 'What is the frequency?', levels: [[0.5, 1, 2], [0.5, 0.75, 1, 1.25, 1.5, 2]], options: [0.5, 0.75, 1, 1.25, 1.5, 2] },
  { key: 'phase', prompt: 'What is the phase at time zero?', levels: [[-90, 0, 90, 180], [-135, -90, -45, 0, 45, 90, 135, 180]], options: [-135, -90, -45, 0, 45, 90, 135, 180] },
];

const prompt = /** @type {HTMLElement} */ (document.querySelector('#prompt'));
const answers = /** @type {HTMLElement} */ (document.querySelector('#answers'));
const feedback = /** @type {HTMLElement} */ (document.querySelector('#feedback'));
const next = /** @type {HTMLButtonElement} */ (document.querySelector('#next'));
const graphDescription = /** @type {Element} */ (document.querySelector('#graph-description'));
const grid = /** @type {Element} */ (document.querySelector('#grid'));
const axes = /** @type {Element} */ (document.querySelector('#axes'));
const ticks = /** @type {Element} */ (document.querySelector('#ticks'));
const curve = /** @type {Element} */ (document.querySelector('#curve'));
const guides = /** @type {Element} */ (document.querySelector('#guides'));

const start = -1;
const end = 3;
/** @param {number} time */
const x = time => 36 + (time - start) * 111;
/** @param {number} value */
const y = value => 91 - value * 24;

const strength = new Map(skills.map(({ key }) => [key, 0]));
const previous = new Map();
let round = 0;

/** @param {string} key @param {number} score */
function updateStrength(key, score) {
  strength.set(key, Math.max(0, Math.min(3, (strength.get(key) ?? 0) + (score ? 1 : -2))));
}

/** @param {number[]} values */
function pick(values) {
  return values[Math.floor(Math.random() * values.length)];
}

/** @param {string} name @param {Record<string, string | number>} attributes */
function svg(name, attributes) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}

/** @param {number} left @param {number} top @param {string} label @param {string} anchor */
function tick(left, top, label, anchor) {
  const element = svg('text', { x: left, y: top, 'text-anchor': anchor });
  element.textContent = label;
  ticks.append(element);
}

const lines = [];
for (let time = start; time <= end; time += 0.25) {
  lines.push(`M${x(time)} 12V170`);
  if (Number.isInteger(time)) tick(x(time), 188, String(time).replace('-', '−'), 'middle');
}
for (let value = -3; value <= 3; value += 0.5) {
  lines.push(`M36 ${y(value)}H480`);
  if (Number.isInteger(value)) tick(26, y(value) + 5, String(value).replace('-', '−'), 'end');
}
grid.setAttribute('d', lines.join(''));
axes.setAttribute('d', `M36 ${y(0)}H480M${x(0)} 12V170`);

/** @param {string} key @param {number} value */
function format(key, value) {
  if (key === 'frequency') return `${value} Hz`;
  if (key === 'phase') return `${value > 0 && value < 180 ? '+' : ''}${String(value).replace('-', '−')}°`;
  return String(value);
}

/** @param {number} x1 @param {number} y1 @param {number} x2 @param {number} y2 */
function guide(x1, y1, x2, y2) {
  guides.append(
    svg('path', { d: `M${x1} ${y1}L${x2} ${y2}` }),
    svg('circle', { cx: x1, cy: y1, r: 4 }),
    svg('circle', { cx: x2, cy: y2, r: 4 }),
  );
}

/** @param {boolean} focus */
function show(focus) {
  const skill = skills[round % skills.length];
  const advanced = (strength.get(skill.key) ?? 0) >= 2;
  const pool = skill.levels[Number(advanced)];
  const target = pick(pool.filter(value => value !== previous.get(skill.key)));
  previous.set(skill.key, target);

  const amplitude = skill.key === 'amplitude' ? target : pick([1, 1.5, 2, 2.5, 3]);
  const frequency = skill.key === 'frequency' ? target : pick(advanced ? [1, 1.25, 1.5] : [1, 2]);
  const phase = skill.key === 'phase' ? target : pick(advanced ? [-135, -45, 45, 135, 180] : [-90, 0, 90]);
  const period = 1 / frequency;
  const crossing = -phase / 360 * period;
  const firstPeak = crossing + period / 4 + Math.ceil((start - crossing - period / 4) / period) * period;

  const points = Array.from({ length: 401 }, (_, index) => {
    const time = start + (end - start) * index / 400;
    const value = amplitude * Math.sin(2 * Math.PI * (time - crossing) / period);
    return `${x(time).toFixed(2)} ${y(value).toFixed(2)}`;
  });
  curve.setAttribute('d', `M${points.join('L')}`);
  const secondPeak = firstPeak + period;
  const direction = phase === 0 ? ' at time zero' : ` ${Number(Math.abs(crossing).toFixed(3))} seconds ${crossing < 0 ? 'before' : 'after'} time zero`;
  graphDescription.textContent = `The midline is zero. Peaks at ${Number(firstPeak.toFixed(3))} and ${Number(secondPeak.toFixed(3))} seconds reach ${amplitude}. The wave crosses zero going up${direction}.`;
  guides.replaceChildren();
  prompt.textContent = skill.prompt;
  feedback.textContent = '';
  next.hidden = true;

  const choices = [target, ...skill.options
    .filter(value => value !== target)
    .map(value => ({ value, rank: Math.abs(value - target) * (1 + Math.random()) }))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 3)
    .map(({ value }) => value)]
    .sort((a, b) => a - b);

  const buttons = choices.map(value => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = format(skill.key, value);
    button.addEventListener('click', () => {
      const correct = value === target;
      for (const [index, choice] of buttons.entries()) {
        choice.disabled = true;
        if (choices[index] === target) choice.dataset.result = 'correct';
      }
      if (!correct) button.dataset.result = 'incorrect';

      let explanation;
      if (skill.key === 'amplitude') {
        guide(x(firstPeak), y(0), x(firstPeak), y(amplitude));
        explanation = 'The guide runs from the midline to a peak.';
      } else if (skill.key === 'frequency') {
        guide(x(firstPeak), y(amplitude), x(secondPeak), y(amplitude));
        explanation = `The peaks are ${Number(period.toFixed(3))} s apart.`;
      } else {
        guide(x(0), y(0), x(crossing), y(0));
        explanation = phase === 0 ? 'The upward crossing is at time zero.' :
          `The upward crossing is ${Number(Math.abs(phase) / 360 * 100).toFixed(1).replace(/\.0$/, '')}% of a period ${crossing < 0 ? 'before' : 'after'} time zero.`;
      }
      feedback.textContent = `${correct ? 'Correct.' : `Answer: ${format(skill.key, target)}.`} ${explanation}`;
      updateStrength(skill.key, Number(correct));
      progress.append({ skill: skill.key, score: Number(correct) });
      rememberTags(context.tags, { signal: correct ? 'practiced' : 'struggled', weight: 1 });
      next.hidden = false;
      next.focus();
    });
    return button;
  });
  answers.replaceChildren(...buttons);
  if (focus) buttons[0].focus();
}

for (const button of document.querySelectorAll('.terms button')) {
  const dialog = document.getElementById(button.getAttribute('aria-controls') ?? '');
  if (!(dialog instanceof HTMLDialogElement)) continue;
  button.addEventListener('click', () => dialog.showModal());
  dialog.querySelector('button')?.addEventListener('click', () => dialog.close());
}

next.addEventListener('click', () => {
  round += 1;
  show(true);
});

void historyReady().then(() => {
  for (const { data } of progress.read()) {
    if (typeof data.skill === 'string' && strength.has(data.skill) && (data.score === 0 || data.score === 1)) {
      updateStrength(data.skill, data.score);
      round += 1;
    }
  }
  show(false);
});
