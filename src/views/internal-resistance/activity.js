import katex from 'katex';

const emf = 6;
const maxCurrent = 3;
const plotLeft = 56;
const plotBottom = 174;
const plotWidth = 360;
const plotHeight = 150;

const formula = document.querySelector('#formula');
const resistance = document.querySelector('input#resistance');
const current = document.querySelector('input#current');
const resistanceValue = document.querySelector('#resistance-value');
const currentValue = document.querySelector('#current-value');
const dropValue = document.querySelector('#drop');
const terminalValue = document.querySelector('#terminal');
const line = document.querySelector('#voltage-line');
const guides = document.querySelector('#guides');
const point = document.querySelector('#operating-point');

if (!(resistance instanceof HTMLInputElement) || !(current instanceof HTMLInputElement)) {
  throw new Error('Missing internal resistance controls');
}

if (formula instanceof HTMLElement) katex.render(String.raw`V = \varepsilon - I r`, formula);

/** @param {number} voltage */
function plotY(voltage) {
  return plotBottom - voltage / emf * plotHeight;
}

const update = () => {
  const r = resistance.valueAsNumber;
  const amps = current.valueAsNumber;
  const drop = amps * r;
  const terminal = emf - drop;
  const x = plotLeft + amps / maxCurrent * plotWidth;
  const y = plotY(terminal);

  line?.setAttribute('d', `M${plotLeft} ${plotY(emf)}L${plotLeft + plotWidth} ${plotY(emf - maxCurrent * r)}`);
  guides?.setAttribute('d', `M${plotLeft} ${y}H${x}V${plotBottom}`);
  point?.setAttribute('cx', String(x));
  point?.setAttribute('cy', String(y));

  if (resistanceValue) resistanceValue.textContent = `${r.toFixed(1)} Ω`;
  if (currentValue) currentValue.textContent = `${amps.toFixed(1)} A`;
  if (dropValue) dropValue.textContent = `${drop.toFixed(2)} V`;
  if (terminalValue) terminalValue.textContent = `${terminal.toFixed(2)} V`;
};

resistance.addEventListener('input', update);
current.addEventListener('input', update);
update();
