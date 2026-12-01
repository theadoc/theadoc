import { attempt, engage, historyReady, recentTags, rememberTags, state } from 'vizint';
import { wordToKeystrokes } from './keystrokes.ts';
import words from './words.mjs';

const practice = /** @type {HTMLElement} */ (document.querySelector('#practice'));
const input = /** @type {HTMLInputElement} */ (document.querySelector('#typing-input'));
const hints = /** @type {HTMLSelectElement} */ (document.querySelector('#hints'));
const current = /** @type {HTMLElement} */ (document.querySelector('#current'));
const upcoming = /** @type {HTMLElement} */ (document.querySelector('#upcoming'));
const wpm = /** @type {HTMLElement} */ (document.querySelector('#wpm'));
const accuracy = /** @type {HTMLElement} */ (document.querySelector('#accuracy'));
const time = /** @type {HTMLElement} */ (document.querySelector('#time'));

const normalize = (/** @type {string} */ text) => text.normalize('NFC').toLowerCase().trim().replace(/\s+/gu, ' ');
const { Segmenter } = Intl;
const tokenizer = new Segmenter('vi', { granularity: 'word' });
const tokens = (/** @type {string} */ text) => [...tokenizer.segment(normalize(text))]
  .filter(part => part.isWordLike).map(part => part.segment).join(' ');
/** @type {[string, string][][]} */
const lines = [];

async function prepareLines() {
  const preferred = (await recentTags({ signal: 'struggled' })).map(({ tag }) => tokens(tag)).filter(Boolean);
  const pool = Object.entries(words);
  for (let i = 0; i < 10; i++) {
    const ranked = preferred.map(tag => pool.findIndex(([prompt]) => (' ' + tokens(prompt) + ' ').includes(' ' + tag + ' ')));
    const match = ranked.find(index => index >= 0);
    const prompts = match === undefined ? [] : pool.splice(match, 1);
    while (prompts.length < 3) prompts.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    lines.push(prompts);
  }
}

let line = 0;
let target = '';
/** @type {HTMLSpanElement[]} */
let characters = [];
let composing = false;
/** @type {number | undefined} */
let pendingCommit;
let completedWords = 0;
let totalChars = 0;
let correctChars = 0;
let elapsed = 0;
/** @type {number | null} */
let runStart = null;
let lastInput = 0;
const idleMs = 10_000;

/** @param {string} value */
function hintMethod(value) {
  return value === 'telex' || value === 'vni' ? value : 'off';
}

/** @param {HTMLElement} row @param {[string, string][]} entries */
function renderRow(row, entries) {
  const method = hintMethod(hints.value);
  const items = entries.map(([word, translation]) => {
    const item = document.createElement('div');
    item.className = 'word';
    const prompt = document.createElement('span');
    prompt.className = 'prompt';
    prompt.lang = 'vi';
    for (const letter of word.normalize('NFC')) {
      const character = document.createElement('span');
      character.textContent = letter;
      prompt.append(character);
    }
    const gloss = document.createElement('span');
    gloss.className = 'gloss';
    gloss.textContent = translation;
    item.append(prompt, gloss);
    if (method !== 'off') {
      const keys = document.createElement('code');
      keys.textContent = wordToKeystrokes(word.normalize('NFC'), method);
      item.append(keys);
    }
    return item;
  });
  row.replaceChildren(...items);
}

/** @param {string} value */
function paint(value) {
  characters.forEach((character, index) => {
    character.className = index < value.length
      ? (value[index] === character.textContent ? 'correct' : 'wrong')
      : (index === value.length ? 'next' : '');
  });
}

function renderLines() {
  const entries = lines[line % lines.length];
  target = entries.map(([word]) => word.normalize('NFC')).join(' ');
  renderRow(current, entries);
  renderRow(upcoming, lines[(line + 1) % lines.length]);
  characters = [];
  current.querySelectorAll('.prompt').forEach((prompt, index) => {
    if (index) characters.length++;
    characters.push(...prompt.querySelectorAll('span'));
  });
  paint(input.value.normalize('NFC'));
}

/** @param {number} now */
function pause(now) {
  if (runStart === null) return;
  elapsed += Math.min(now, lastInput + idleMs) - runStart;
  runStart = null;
}

function tick() {
  const now = performance.now();
  if (now >= lastInput + idleMs) pause(now);
  const ms = elapsed + (runStart === null ? 0 : now - runStart);
  const typed = input.value.trim();
  const words = completedWords + (typed ? typed.split(/\s+/).length : 0);
  wpm.textContent = String(ms > 0 ? Math.round(words * 60_000 / ms) : 0);
  accuracy.textContent = `${totalChars ? Math.round(correctChars * 100 / totalChars) : 100}%`;
  time.textContent = `${Math.round(ms / 1000)}s`;
}

/** @param {boolean} provisional */
function update(provisional) {
  engage();
  const now = performance.now();
  if (now >= lastInput + idleMs) pause(now);
  lastInput = now;
  if (!document.hidden && runStart === null) runStart = now;

  const value = input.value.normalize('NFC');
  if (provisional || value.length < target.length) {
    paint(value);
    return;
  }
  let correct = 0;
  for (let i = 0; i < target.length; i++) {
    if (target[i] === value[i]) correct++;
  }
  totalChars += target.length;
  correctChars += correct;
  completedWords += lines[line % lines.length].length;
  const score = correct / target.length;
  rememberTags(lines[line % lines.length].map(([prompt]) => prompt), { signal: 'practiced', weight: 1 });
  line++;
  input.value = '';
  renderLines();
  attempt({ score });
  tick();
}

input.addEventListener('compositionstart', () => {
  clearTimeout(pendingCommit);
  composing = true;
});

input.addEventListener('compositionend', () => {
  composing = false;
  clearTimeout(pendingCommit);
  const composingLine = line;
  // Give the browser's final input event the first chance to settle the line.
  pendingCommit = window.setTimeout(() => {
    if (line === composingLine && !composing) update(false);
  }, 0);
});

input.addEventListener('input', event => {
  const composingInput = /** @type {InputEvent} */ (event).isComposing;
  if (!composingInput) clearTimeout(pendingCommit);
  update(composing || composingInput);
});

hints.addEventListener('change', () => {
  state.set('keystroke-hints', hintMethod(hints.value));
  if (lines.length) renderLines();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    pause(performance.now());
    tick();
  }
});

input.disabled = true;
void Promise.all([historyReady(), prepareLines()]).then(() => {
  hints.value = hintMethod(state.get('keystroke-hints'));
  renderLines();
  input.disabled = false;
  if (window === window.top && document.activeElement === document.body) input.focus({ preventScroll: true });
});
setInterval(tick, 500);
