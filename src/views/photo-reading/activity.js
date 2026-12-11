import { datasetSetup } from 'theadoc';
import { datasetSession, history, learn, loadProblem, normalizeRef, query, topics } from 'theadoc';
import { byPhoto, lastRead, pickSentence, sentenceHint } from './picker.mjs';

/**
 * @typedef {import('./picker.mjs').Sentence} Sentence
 * @typedef {{ language: string, name: string, dir: string, level: string }} Meta
 * @typedef {{ id: string, path: string, width: number, height: number }} Photo
 * @typedef {{
 *   meta: Meta, sentences: Sentence[], photos: Map<string, Photo>, byPhoto: Map<string, number[]>,
 *   pack: import('theadoc').Pack,
 * }} Language
 * @typedef {import('./picker.mjs').Card} Card
 */

/** The learning event score of each grade: missed, partly, got it, easy. */
const SCORES = /** @type {const} */ ([-2, -1, 1, 2]);

/** @param {string} id */
const node = id => /** @type {HTMLElement} */ (document.getElementById(id));
const card = node('card');
const photoNode = /** @type {HTMLImageElement} */ (node('photo'));
const sentenceNode = node('sentence');
const statusNode = node('status');
const grades = node('grades');

/** @type {Language | undefined} */
let data;
/** @type {import('theadoc').ScopedState | undefined} */
let scoped;
/** @type {Card | undefined} */
let current;
let busy = false;

/** @param {string} [text] */
function setStatus(text = '') {
  statusNode.textContent = text;
}

const begin = () => datasetSession({
  slots: { target: 'required', photos: 'required' },
  async load({ target, photos }) {
    const textPack = /** @type {import('theadoc').Pack} */ (target);
    const photoPack = /** @type {import('theadoc').Pack} */ (photos);
    /** @type {[Sentence[], Photo[]]} */
    const [sentences, list] = await Promise.all([textPack.json('sentences.json'), photoPack.json('photos.json')]);
    const known = new Map(list.map(photo => [photo.id, photo]));
    const usable = sentences.filter(sentence => known.has(sentence.photo));
    return /** @type {Language} */ ({
      meta: textPack.meta, sentences: usable, photos: known, byPhoto: byPhoto(usable), pack: photoPack,
    });
  },
  scope: language => language.meta.language,
  async start(language, state, signal) {
    data = language;
    scoped = state;
    sentenceNode.dir = language.meta.dir;
    sentenceNode.lang = language.meta.language;
    const saved = /** @type {Card | undefined} */ (state.get('card'));
    const resumable = saved && (language.byPhoto.get(saved.photo)?.length ?? 0) > saved.step;
    await show(resumable ? saved : await nextCard(), signal);
  },
  onStatus(status) {
    if (status.state === 'loading') {
      data = current = undefined;
      card.hidden = true;
      setStatus('Loading…');
    } else if (status.state === 'error') {
      statusNode.replaceChildren(loadProblem(status, 'Could not load the photos and sentences.'));
    }
  },
});

/** The signal namespace of the language's words, such as `ita-word`. @param {Language} language */
const wordNamespace = language => `${language.meta.language}-word`;

/** A sentence on another photo. @returns {Promise<Card | undefined>} */
async function nextCard() {
  if (!data) return undefined;
  const language = data;
  const summaries = await query({ ns: wordNamespace(language), limit: 500 });
  /** @type {Map<string, number>} */
  const struggled = new Map();
  for (const { ref, meanScore, effort } of summaries) {
    if (meanScore !== null) struggled.set(ref, (1 - meanScore) * Math.min(1, effort));
  }
  // Hints are keyed by normalized ref; the picker sees the dataset's own words.
  /** @type {Map<string, number>} */
  const byWord = new Map();
  for (const { words } of language.sentences) {
    for (const word of words) {
      const hint = struggled.get(normalizeRef(`${wordNamespace(language)}:${word}`) ?? '');
      if (hint) byWord.set(word, hint);
    }
  }
  return pickSentence(language.byPhoto, lastRead(history(), language.meta.language),
    index => sentenceHint(language.sentences[index], byWord), { current: current?.photo });
}

/** @param {Card | undefined} next @param {AbortSignal} [signal] */
async function show(next, signal) {
  if (!data) return;
  const language = data;
  if (!next) {
    card.hidden = true;
    setStatus('There are no sentences in this language yet.');
    return;
  }
  const photo = /** @type {Photo} */ (language.photos.get(next.photo));
  const sentence = language.sentences[/** @type {number[]} */ (language.byPhoto.get(next.photo))[next.step]];
  if (next.photo !== current?.photo || !photoNode.src) {
    const url = await language.pack.blobUrl(photo.path);
    if (signal?.aborted || language !== data) return;
    photoNode.width = photo.width;
    photoNode.height = photo.height;
    photoNode.src = url;
  }
  current = next;
  scoped?.set('card', next);
  sentenceNode.textContent = sentence.text;
  card.hidden = false;
  setStatus();
  progressLine();
}

function progressLine() {
  if (!data || !current) return;
  const read = history().filter(entry => /** @type {{ language?: string }} */ (entry.data)?.language === data?.meta.language).length;
  node('progress').textContent = `${data.meta.name} · ${read} read`;
}

/** @param {number} level 0 missed, 1 partly, 2 got it, 3 easy */
async function grade(level) {
  if (!data || !current || busy) return;
  const language = data;
  const at = current;
  const index = /** @type {number[]} */ (language.byPhoto.get(at.photo))[at.step];
  const sentence = language.sentences[index];
  const score = SCORES[level];
  learn({ about: topics, score, data: { language: language.meta.language, photo: at.photo, sentence: at.step } });
  const refs = sentence.words.map(word => `${wordNamespace(language)}:${word}`);
  for (let i = 0; i < refs.length; i += 32) learn({ about: refs.slice(i, i + 32), score });
  busy = true;
  try {
    await show(await nextCard());
  } finally {
    busy = false;
  }
}

for (const button of grades.querySelectorAll('button')) {
  button.addEventListener('click', () => void grade(Number(/** @type {HTMLElement} */ (button).dataset.grade)));
}
document.addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]') || card.hidden) return;
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat || event.defaultPrevented) return;
  if (['1', '2', '3', '4'].includes(event.key)) void grade(Number(event.key) - 1);
});

/** @type {ReturnType<typeof begin> | undefined} */
let session;
void datasetSetup('target', () => { session ??= begin(); });
