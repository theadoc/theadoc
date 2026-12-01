import { attempt, context, datasetPicker, datasetSession, history, loadProblem, reportHeight, target } from 'vizint';
import { draw, factKey, replay } from './scheduler.mjs';

/** @typedef {import('./scheduler.mjs').Flag} Flag */
/** @typedef {NonNullable<ReturnType<typeof draw>>} Question */

const main = /** @type {HTMLElement} */ (document.querySelector('main'));
const prompt = /** @type {HTMLElement} */ (document.querySelector('#prompt'));
const status = /** @type {HTMLElement} */ (document.querySelector('#status'));
const feedback = /** @type {HTMLElement} */ (document.querySelector('#feedback'));
const practice = /** @type {HTMLElement} */ (document.querySelector('#practice'));
const image = /** @type {HTMLImageElement} */ (document.querySelector('.flag img'));
const answers = /** @type {HTMLElement} */ (document.querySelector('#answers'));
const again = /** @type {HTMLButtonElement} */ (document.querySelector('#again'));
const retry = /** @type {HTMLButtonElement} */ (document.querySelector('#retry'));

document.querySelector('#credits')?.append(datasetPicker('flags'));
reportHeight(main, () => main.getBoundingClientRect().height + main.offsetTop * 2);

datasetSession({
  slots: { flags: 'required' },
  async load({ flags }) {
    if (!flags) throw Error('Missing flags dataset');
    const rows = /** @type {Flag[]} */ (await flags.json('flags.json'));
    return { pack: flags, rows };
  },
  start({ pack, rows }, _state, signal) {
    const flags = new Map(rows.map(flag => [flag.code, flag]));
    const facts = new Map(rows.map(flag => [flag.code, target('fact', factKey(flag.code))]));
    const codesByFact = new Map([...facts].map(([code, fact]) => [fact.id, code]));
    /** @param {string} [last] */
    const next = last => draw(flags, replay(history(), context.app, codesByFact), last);

    /** @param {Question} question */
    async function show(question) {
      if (signal.aborted) return;
      practice.hidden = true;
      again.hidden = retry.hidden = true;
      status.textContent = 'Loading flag…';
      try {
        image.src = await pack.blobUrl(question.flag.path);
        await image.decode();
      } catch {
        if (signal.aborted) return;
        status.textContent = 'Could not load this flag.';
        retry.hidden = false;
        retry.onclick = () => void show(question);
        return;
      }
      if (signal.aborted) return;
      status.textContent = '';
      feedback.textContent = '';
      let graded = false;
      let done = false;
      /** @type {Question | undefined} */
      let upcoming;
      const buttons = question.options.map(option => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = option.name;
        button.onclick = () => {
          if (signal.aborted || done || button.disabled) return;
          const correct = option === question.flag;
          if (!graded) {
            graded = true;
            const fact = facts.get(question.flag.code);
            if (!fact) throw Error('Missing flag fact');
            attempt({ score: Number(correct), targets: [fact],
              activity: 'flags-practice/distractor/' + question.other.code.toLowerCase() });
            upcoming = next(question.flag.code);
            if (upcoming) pack.prefetch([upcoming.flag.path]);
          }
          button.disabled = true;
          button.classList.add(correct ? 'correct' : 'wrong');
          feedback.textContent = correct ? 'Correct.' : 'Try the other country.';
          if (correct) {
            done = true;
            buttons.forEach(answer => { answer.disabled = true; });
            setTimeout(() => advance(upcoming ?? next(question.flag.code), true), 600);
          } else {
            buttons.find(answer => !answer.disabled)?.focus();
          }
        };
        return button;
      });
      answers.replaceChildren(...buttons);
      practice.hidden = false;
    }

    /** @param {Question | undefined} question @param {boolean} [moveFocus] */
    function advance(question, moveFocus = false) {
      if (signal.aborted) return;
      if (question) {
        if (moveFocus) prompt.focus();
        void show(question);
        return;
      }
      practice.hidden = true;
      feedback.textContent = '';
      status.textContent = flags.size < 2 ? 'No flags to practice.' : 'Nothing due right now.';
      again.hidden = flags.size < 2;
      if (moveFocus && !again.hidden) again.focus();
    }

    again.onclick = () => advance(next(), true);
    advance(next());
  },
  onStatus(statusUpdate) {
    if (statusUpdate.state === 'ready') return;
    practice.hidden = again.hidden = retry.hidden = true;
    feedback.textContent = '';
    if (statusUpdate.state === 'error') {
      status.replaceChildren(loadProblem(statusUpdate, 'Could not load the flags.'));
    } else {
      status.textContent = 'Loading flags…';
    }
  },
});
