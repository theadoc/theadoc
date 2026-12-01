import { attempt, datasetSession, engage, historyReady, loadProblem, slot, state, target } from 'vizint';
import { BoardScene } from './boardScene';
import { createRelationshipIndex, planRound } from './tasks';
import { loadLearningSnapshot, recordCompletedRound } from './learningStore';

const game = document.querySelector('#game');
const setup = /** @type {HTMLDialogElement} */ (document.querySelector('#setup'));
const board = /** @type {HTMLDivElement} */ (document.querySelector('#board'));
const prompt = document.querySelector('#prompt');
const problem = document.querySelector('#problem');
const start = /** @type {HTMLButtonElement} */ (document.querySelector('#start'));
const replay = /** @type {HTMLButtonElement} */ (document.querySelector('#replay'));
const languageButton = /** @type {HTMLButtonElement} */ (document.querySelector('#language-button'));
const audio = new Audio();
const languages = slot('language');
const localeTags = new Map([
  ['fra', 'fr'], ['deu', 'de'], ['ita', 'it'], ['arb', 'ar'], ['tur', 'tr'], ['vie', 'vi'],
]);

let selected = '';
let streak = { current: 0, best: 0, baseline: 0 };
/** @type {import('vizint').Pack | undefined} */
let modelPack;
/** @type {import('./types').RoundPlan | undefined} */
let round;
/** @type {{ code: string, speech: import('vizint').Pack, index: import('./types').RelationshipIndex, signal: AbortSignal } | undefined} */
let practice;
/** @type {ReturnType<typeof datasetSession> | undefined} */
let session;
/** @type {BoardScene | undefined} */
let scene;
let wrong = false;
let replayVersion = 0;
let transitioning = false;
/** @type {number | undefined} */
let nextRound;

function renderStreak() {
  const { current, best, baseline } = streak;
  const record = current > baseline;
  game?.toggleAttribute('data-record', record);
  const title = `Current streak: ${current}.${record ? ` Previous record: ${baseline}.` : best ? ` Record: ${best}.` : ''}`;
  document.querySelector('#streak')?.setAttribute('title', title);
  document.querySelector('#streak')?.setAttribute('aria-label', title);
  const count = document.querySelector('#streak-count');
  if (count) count.textContent = String(current);
  const fill = document.getElementById('current-fill');
  const previous = document.getElementById('record-fill');
  if (fill) fill.style.width = `${record ? 100 : best ? current / best * 100 : 0}%`;
  if (previous) previous.style.width = `${record ? baseline / current * 100 : 0}%`;
}

function saveStreak() {
  state.set('streak', streak);
  renderStreak();
}

function resetAudio() {
  replayVersion += 1;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  replay.disabled = true;
}

async function playAudio() {
  if (replay.disabled) return;
  audio.currentTime = 0;
  await audio.play().catch(() => {});
}

replay.onclick = () => void playAudio();
audio.onerror = () => { if (audio.getAttribute('src')) replay.disabled = true; };

/** @param {string} text */
function showPrompt(text) {
  if (prompt) prompt.textContent = text;
}

/** @param {typeof practice} active */
async function startRound(active) {
  if (!active || active.signal.aborted || !scene) return;
  resetAudio();
  const version = replayVersion;
  round = undefined;
  const snapshot = loadLearningSnapshot(active.code);
  const planned = planRound({
    languageProgress: snapshot.progress,
    learningItemsByObjectName: snapshot.itemsByObjectName,
    sentenceItemsByKey: snapshot.sentenceItemsByKey,
    relationshipIndex: active.index,
  });
  await scene.initialize(planned.placedObjects);
  if (active.signal.aborted || destroyed) return;
  wrong = false;
  transitioning = false;
  round = planned;
  scene.setActiveTask(planned.activeTask);
  prompt?.classList.remove('success');
  showPrompt(planned.activeTask.text);
  prompt?.setAttribute('lang', localeTags.get(active.code) ?? '');
  game?.setAttribute('data-ready', '');
  const path = `audio/${planned.activeTask.key}-${planned.activeTask.textIndex + 1}.mp3`;
  if (!active.speech.has(path)) return;
  try {
    const url = await active.speech.blobUrl(path);
    if (active.signal.aborted || version !== replayVersion) return;
    audio.src = url;
    replay.disabled = false;
    void playAudio();
  } catch {
    // The written instruction remains playable if a clip cannot be read.
  }
}

function handleIncorrectDrop() {
  if (!practice || !round || transitioning || wrong) return;
  wrong = true;
  if (streak.current) {
    streak = { ...streak, current: 0, baseline: streak.best };
    saveStreak();
  }
}

function handleTaskCompleted() {
  if (!practice || !round || transitioning) return;
  const active = practice;
  const { activeTask, difficulty } = round;
  transitioning = true;
  if (!wrong) {
    const current = streak.current + 1;
    streak = { current, best: Math.max(current, streak.best), baseline: streak.current ? streak.baseline : streak.best };
    saveStreak();
  }
  prompt?.classList.add('success');
  recordCompletedRound(active.code, activeTask, difficulty, wrong ? 'wrong' : 'correct');
  const skill = target('skill', `tprboard/${active.code}/follow-instructions`);
  attempt({ score: wrong ? 0 : 1, targets: [skill], activity: `tprboard/${active.code}` });
  nextRound = window.setTimeout(() => {
    void startRound(active).catch(error => {
      if (!active.signal.aborted) {
        console.error(error);
        void session?.reload();
      }
    });
  }, 600);
}

/** @param {string} id */
function selectLanguage(id) {
  selected = id;
  const option = languages.option(id);
  const label = document.querySelector('#selected-language');
  if (label) label.textContent = `Current: ${option.title}`;
  for (const button of document.querySelectorAll('#languages button')) {
    button.setAttribute('aria-pressed', String(button.getAttribute('data-language') === id));
  }
  start.disabled = false;
}

/** @param {string} id */
function begin(id) {
  selectLanguage(id);
  languageButton.textContent = languages.option(id).title;
  if (languages.current === id) state.set('slot:language', id);
  languages.select(id);
  if (session) return;
  session = datasetSession({
    slots: { models: 'required', language: 'required' },
    async load({ models, language }) {
      if (!models || !language) throw new Error('Missing TPR Board datasets');
      /** @type {import('./types').PlacedObject[]} */
      const objects = await models.json('objects.json');
      /** @type {import('./types').LocaleTaskMap} */
      const tasks = await language.json('tasks.json');
      const index = createRelationshipIndex(objects.filter(({ record }) => models.has(`models/${record.model}`)), tasks);
      return { models, speech: language, code: String(language.meta.language), index };
    },
    async start({ models, ...active }, _scoped, signal) {
      if (destroyed) return;
      modelPack = models;
      practice = { ...active, signal };
      selectLanguage(active.speech.id);
      languageButton.textContent = active.speech.title;
      state.set('slot:language', active.speech.id);
      await startRound(practice);
    },
    onStatus(status) {
      problem?.replaceChildren();
      if (status.state === 'ready') return;
      clearTimeout(nextRound);
      practice = undefined;
      round = undefined;
      game?.removeAttribute('data-ready');
      resetAudio();
      prompt?.removeAttribute('lang');
      prompt?.classList.remove('success');
      void scene?.initialize([]);
      showPrompt(status.state === 'loading' ? 'Loading…' : 'Unable to start a new round.');
      if (status.state === 'error') problem?.append(loadProblem(status, 'Could not load the board or tasks.'));
    },
  });
}

async function initialize() {
  try {
    scene = new BoardScene(board, {
      async modelBytes(path) {
        if (!modelPack) throw new Error('Board models have not loaded');
        const bytes = await modelPack.bytes(`models/${path}`);
        return new Uint8Array(bytes).buffer;
      },
      onIncorrectDrop: handleIncorrectDrop,
      onTaskCompleted: handleTaskCompleted,
    });
    await scene.initialize([]);
  } catch {
    showPrompt('This board needs a browser with WebGL 2 support.');
    languageButton.disabled = true;
    return;
  }

  for (const option of languages.options) {
    const button = document.createElement('button');
    const code = document.createElement('small');
    button.type = 'button';
    button.dataset.language = option.id;
    button.setAttribute('aria-pressed', 'false');
    code.textContent = option.id.slice('tprboard-'.length);
    button.append(option.title, code);
    button.onclick = () => selectLanguage(option.id);
    document.querySelector('#languages')?.append(button);
  }

  start.onclick = () => {
    if (!selected) return;
    setup.close();
    begin(selected);
  };
  setup.addEventListener('cancel', event => { if (!session) event.preventDefault(); });
  languageButton.onclick = () => {
    if (session) selectLanguage(languages.current);
    setup.showModal();
  };
  board.addEventListener('pointerdown', () => {
    if (!practice || !round) return;
    const { code } = practice;
    engage({ activity: `tprboard/${code}`, targets: [target('skill', `tprboard/${code}/follow-instructions`)] });
  });

  await historyReady();
  if (destroyed) return;
  streak = state.get('streak') ?? streak;
  renderStreak();
  const saved = state.get('slot:language');
  const linked = linkedLanguage();
  const id = [linked, saved].find(value => languages.options.some(option => option.id === value));
  if (id) begin(id);
  else {
    showPrompt('Choose a language to begin.');
    setup.showModal();
  }
}

function linkedLanguage() {
  const id = new URLSearchParams(location.hash.slice(1)).get('language');
  return languages.options.find(option => option.id === id)?.id;
}

addEventListener('hashchange', () => {
  const id = linkedLanguage();
  if (!id || session || !scene || destroyed) return;
  if (setup.open) setup.close();
  begin(id);
});

let destroyed = false;
addEventListener('pagehide', event => {
  if (event.persisted) return;
  destroyed = true;
  clearTimeout(nextRound);
  resetAudio();
  scene?.dispose();
  scene = undefined;
  practice = undefined;
});
void initialize();
