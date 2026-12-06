import { observe } from 'theadoc';

/** @param {number} integer @param {number} places */
const decimal = (integer, places) => (integer / 10 ** places).toFixed(places);

/**
 * @param {number} [previousValue] Avoids repeating the last question.
 * @returns {{ value: number, prompt: string, options: string[], correct: number }}
 */
function newQuestion(previousValue) {
  // Sample an integer count of thousandths with a nonzero hundredths digit.
  // Grade using integers so a decimal tie is exact.
  const tenths = 12 + Math.floor(Math.random() * 88);
  const remainder = 10 + Math.floor(Math.random() * 90);
  let value = tenths * 100 + remainder;
  if (value === previousValue) value += remainder === 99 ? -1 : 1;

  const lower = Math.floor(value / 100);
  const upper = lower + 1;
  const correct = value % 100 >= 50 ? upper : lower;
  const options = [decimal(lower, 1), decimal(upper, 1), decimal(value, 3), decimal(Math.floor(value / 1000), 0)];
  for (let index = options.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [options[index], options[other]] = [options[other], options[index]];
  }

  return {
    value,
    prompt: decimal(value, 3),
    options,
    correct: options.indexOf(decimal(correct, 1)),
  };
}

const questionPrompt = /** @type {HTMLParagraphElement} */ (document.querySelector('#prompt'));
const options = /** @type {HTMLDivElement} */ (document.querySelector('#options'));
const feedback = /** @type {HTMLParagraphElement} */ (document.querySelector('#feedback'));
const next = /** @type {HTMLButtonElement} */ (document.querySelector('#next'));
let question = newQuestion();
let answered = false;

/** @param {number} choice */
function answer(choice) {
  if (answered) return;
  answered = true;
  for (const option of options.querySelectorAll('button')) option.disabled = true;
  options.children[choice].setAttribute('aria-pressed', 'true');
  const correct = choice === question.correct;
  feedback.textContent = correct ? 'Correct.' : `The answer is ${question.options[question.correct]}.`;
  observe({ score: correct ? 1 : 0 });
  next.hidden = false;
}

function show() {
  const focus = answered;
  answered = false;
  questionPrompt.textContent = question.prompt;
  feedback.textContent = '';
  next.hidden = true;
  options.replaceChildren(...question.options.map((label, choice) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', () => answer(choice));
    return button;
  }));
  if (focus) options.querySelector('button')?.focus();
}

next.addEventListener('click', () => {
  question = newQuestion(question.value);
  show();
});
show();
