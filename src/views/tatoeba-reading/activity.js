import { translationChoices } from './languages.mjs';
import { datasetChoice, datasetSetup, illustratedChoice } from 'theadoc';
import { progress as store, datasetPicker, datasetSession, loadProblem, normalizeRef, observe, query, slot, state, topics } from 'theadoc';
import { EASY, Model, blame, replay } from './learner.mjs';
import { flemmasOf, pick } from './scheduler.mjs';

/**
 * @typedef {import('./scheduler.mjs').Sentence} Sentence
 * @typedef {import('./scheduler.mjs').Choice} Choice
 * @typedef {{ language: string, name: string, dir: string, mode: string,
 *   learners: string[], bands: { band: number, sentences: number, maxRank: number | null }[] }} Meta
 * @typedef {[string, number, string, string]} Translation text, sentence id, via, owner
 * @typedef {{
 *   meta: Meta, flemmas: [string, string][], ranks: number[], aliases: Record<string, string>,
 *   index: Map<string, number>, sentences: Sentence[], byFlemma: Map<number, number[]>,
 *   translations: Map<number, Translation[]>, bands: Set<number>, packs: { target: import('theadoc').Pack, gloss: import('theadoc').Pack },
 *   learner: string, refs?: Map<string, number>,
 * }} Language
 */

/** @param {string} id */
const node = id => /** @type {HTMLElement} */ (document.getElementById(id));
const sentenceNode = node('sentence');
const statusNode = node('status');
const card = node('card');
const answer = node('answer');
const revealButton = /** @type {HTMLButtonElement} */ (node('reveal'));
const grades = node('grades');
const translationCredits = node('translation-credits');
const sources = /** @type {HTMLDetailsElement} */ (node('sources'));

const PREDICTIONS = 2000;
const VIA = /** @type {Record<string, string>} */ ({ eng: 'English', deu: 'German' });

// The translations follow the language: each language names the learner
// languages it has translations into, and the first available one is used.
const glosses = slot('gloss');
node('picker').append(datasetPicker('target', { selectable: false }));
node('gloss-credit').append(datasetPicker(glosses));
node('gloss-credit').querySelector('label')?.setAttribute('hidden', '');

/** @type {Language | undefined} The loaded language. */
let data;
/** @type {import('theadoc').ScopedState | undefined} State of the loaded language. */
let scoped;
/** @type {Choice | undefined} */
let current;
/** @type {Model | undefined} The learner model the current sentence was picked with. */
let pickedWith;
let revealed = false;

function setStatus(text = '') {
  statusNode.textContent = text;
}


function scope() {
  if (!data) throw new Error('No language loaded');
  return { language: data.meta.language, aliases: data.aliases, index: data.index };
}

function model() {
  if (!data) throw new Error('No language loaded');
  return new Model(replay(store.read(), scope(), data.ranks), data.ranks);
}

// Bands hold sentences by their rarest word. A learner needs the bands up to a
// little beyond their frontier; small-corpus languages load everything.
/** @param {Model} learner */
function neededBands(learner) {
  if (!data) return [];
  if (data.meta.mode === 'small-corpus') return data.meta.bands.map(({ band }) => band);
  const reach = learner.frontier() + 500;
  let previous = 0;
  const bands = [];
  for (const { band, maxRank } of data.meta.bands) {
    if (previous < reach) bands.push(band);
    previous = maxRank ?? Infinity;
  }
  return bands;
}

/** @param {number[]} bands */
async function loadBands(bands) {
  if (!data) return;
  const loaded = data;
  const missing = bands.filter(band => !loaded.bands.has(band));
  const name = (/** @type {number} */ band) => `band-${String(band).padStart(2, '0')}.json`;
  const parts = await Promise.all(missing.map(async band => {
    const path = `${loaded.meta.language}/${name(band)}`;
    /** @type {[[number, string, string, number[][], number, number | null][], Record<string, Translation[]>]} */
    const [rows, translations] = await Promise.all([
      loaded.packs.target.json(`bands/${name(band)}`),
      loaded.packs.gloss.has(path) ? loaded.packs.gloss.json(path) : {},
    ]);
    return { band, rows, translations };
  }));
  if (loaded !== data) return;
  for (const { band, rows, translations } of parts) {
    loaded.bands.add(band);
    for (const [sid, text, owner, tokens, cheap, llm] of rows) {
      if (!translations[sid]) continue;
      const position = loaded.sentences.push({ sid, text, owner, tokens, cheap, llm }) - 1;
      for (const index of flemmasOf(loaded.sentences[position])) {
        const list = loaded.byFlemma.get(index) ?? [];
        list.push(position);
        loaded.byFlemma.set(index, list);
      }
      loaded.translations.set(sid, translations[sid]);
    }
  }
}

// Loads the selected language and its translations, then schedules.
const begin = () => datasetSession({
  slots: { target: 'required' },
  async load({ target: loaded }) {
    const pack = /** @type {import('theadoc').Pack} */ (loaded);
    const meta = /** @type {Meta} */ (pack.meta);
    const learner = meta.learners.find(code => glosses.current === `tatoeba-gloss-${code}`)
      ?? meta.learners.find(code => glosses.options.some(option => option.id === `tatoeba-gloss-${code}`));
    if (!learner) throw new Error(`No translations for ${meta.name}`);
    glosses.select(`tatoeba-gloss-${learner}`);
    /** @type {[import('theadoc').Pack, [string, string][], { rank: number[] }, Record<string, string>]} */
    const [gloss, flemmas, freq, aliases] = await Promise.all([
      glosses.load(), pack.json('flemmas.json'), pack.json('freq.json'), pack.json('aliases.json'),
    ]);
    return /** @type {Language} */ ({
      meta, flemmas, ranks: freq.rank, aliases, index: new Map(flemmas.map(([flemma], index) => [flemma, index])),
      sentences: [], byFlemma: new Map(), translations: new Map(), bands: new Set(),
      packs: { target: pack, gloss }, learner,
    });
  },
  scope: language => language.meta.language,
  async start(language, state, signal) {
    data = language;
    scoped = state;
    node('language-pair').textContent = `${language.meta.name} → ${VIA[language.learner] ?? glosses.option().title}`;
    node('translations').lang = language.learner === 'deu' ? 'de' : 'en';
    sentenceNode.dir = language.meta.dir;
    sentenceNode.lang = language.meta.language;
    const previous = pendingCard;
    pendingCard = undefined;
    if (previous?.language === language.meta.language) {
      await loadBands(neededBands(model()));
      if (signal.aborted) return;
      if (language.translations.has(previous.card.sentence.sid)) {
        current = previous.card;
        present(current.sentence);
        pickedWith = model();
        if (previous.revealed) reveal();
        return;
      }
      await next();
      if (!signal.aborted && current) setStatus('This sentence has a translation in the selected language. The previous sentence did not.');
      return;
    }
    await next();
  },
  onStatus(status) {
    if (status.state === 'loading') {
      data = current = pickedWith = undefined;
      card.hidden = revealButton.hidden = grades.hidden = true;
      node('language-pair').textContent = '';
      node('progress').textContent = '';
      node('credit').replaceChildren();
      translationCredits.replaceChildren();
      setStatus('Loading…');
    } else if (status.state === 'error') {
      statusNode.replaceChildren(loadProblem(status, `Could not load the ${slot('target').option().title}.`));
    }
  },
});

/** The signal namespace of the language's words, such as `vie-word`. @param {Language} language */
const wordNamespace = language => `${language.meta.language}-word`;

/** @param {Language} language @param {number} index */
const wordRef = (language, index) => `${wordNamespace(language)}:${language.flemmas[index][0]}`;

/**
 * How much other views saw the learner struggle with each flemma, 0 to 1.
 * @param {Language} language @param {import('theadoc').SignalSummary[]} summaries
 */
function hints(language, summaries) {
  language.refs ??= new Map(language.flemmas.map((_, index) => [normalizeRef(wordRef(language, index)) ?? '', index]));
  /** @type {Map<number, number>} */
  const result = new Map();
  for (const { ref, meanScore, effort } of summaries) {
    const index = language.refs.get(ref);
    if (index !== undefined && meanScore !== null) result.set(index, (1 - meanScore) * Math.min(1, effort));
  }
  return result;
}

async function next() {
  if (!data) return;
  const signal = session?.signal;
  const picker = model();
  const [, struggled] = await Promise.all([
    loadBands(neededBands(picker)),
    query({ ns: wordNamespace(data), limit: 500 }),
  ]);
  if (signal?.aborted || !data) return;
  pickedWith = picker;
  current = pick(picker, data.sentences, data.byFlemma, { mode: data.meta.mode, hints: hints(data, struggled) });
  progress(picker);
  if (!current) {
    card.hidden = revealButton.hidden = grades.hidden = true;
    setStatus('No sentences left for now. Come back when words are due.');
    return;
  }
  present(current.sentence);
}

/** @param {Model} model */
function progress(model) {
  const now = new Date();
  const due = [...model.cards.keys()].filter(index => model.due(index, now)).length;
  // The level is only a starting guess until a few sentences are graded.
  const level = model.sentences < 5 ? '' : model.known < 50 ? 'Beginner · '
    : `~${model.known.toLocaleString('en')} words known · `;
  node('progress').textContent = `${level}${model.cards.size} words tracked · ${due} due · ${model.sentences} sentences read`;
}

/** @param {Sentence} sentence */
function present(sentence) {
  revealed = false;
  sentenceNode.textContent = sentence.text;
  node('translations').replaceChildren();
  answer.hidden = grades.hidden = true;
  card.hidden = revealButton.hidden = false;
  translationCredits.replaceChildren();
  sources.open = false;
  node('credit').replaceChildren(link(`#${sentence.sid} by ${sentence.owner}`, sentence.sid), ' · CC BY 2.0 FR');
  setStatus();
}

/** @param {string} text @param {number} sid */
function link(text, sid) {
  const anchor = document.createElement('a');
  anchor.href = `https://tatoeba.org/en/sentences/show/${sid}`;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.textContent = text;
  return anchor;
}

function reveal() {
  if (!current || revealed || !data) return;
  revealed = true;
  const loaded = data;
  const translations = loaded.translations.get(current.sentence.sid) ?? [];
  node('translations').replaceChildren(...translations.map(([text]) => {
    const item = document.createElement('li');
    item.textContent = text;
    return item;
  }));
  translationCredits.replaceChildren(...translations.map(([, sid, via, owner]) => {
    const item = document.createElement('li');
    item.append(via === 'direct' ? '' : `via ${VIA[via] ?? via} · `, link(`#${sid} by ${owner}`, sid));
    return item;
  }));
  const revealHadFocus = document.activeElement === revealButton;
  revealButton.hidden = true;
  answer.hidden = grades.hidden = false;
  if (revealHadFocus) sentenceNode.focus({ preventScroll: true });
}

/**
 * Records how much of the sentence was understood; the learner model infers
 * the level and the words from it on replay.
 * @param {number} level 0 missed, 1 partly, 2 got it, 3 easy
 */
function grade(level) {
  if (!current || !revealed || !data) return;
  const { meta, flemmas } = data;
  const indexes = flemmasOf(current.sentence);
  reportWords(data, indexes, level);
  const words = indexes.map(index => flemmas[index][0]);
  const event = store.append({ language: meta.language, sid: current.sentence.sid, grade: level, words });
  const log = /** @type {unknown[]} */ (scoped?.get('predictions') ?? []);
  log.push({ event: event.id, pAllKnown: round(current.pAllKnown), pUnderstood: round(current.pUnderstood),
    nNew: current.nNew, grade: level });
  scoped?.set('predictions', log.slice(-PREDICTIONS));
  revealed = false;
  current = undefined;
  if (card.contains(document.activeElement)) node('reading').focus({ preventScroll: true });
  card.hidden = grades.hidden = true;
  setStatus('Loading…');
  const signal = session?.signal;
  void next().catch(() => {
    if (signal?.aborted) return;
    setStatus('Could not load the next sentence.');
  });
}

/** @param {number} value */
const round = value => Math.round(value * 1e4) / 1e4;

/**
 * Reports the grade as signals: the view's topics scored by the grade, and
 * each word scored by how unlikely it is to have been what the learner missed.
 * @param {Language} language @param {number[]} indexes @param {number} level
 */
function reportWords(language, indexes, level) {
  observe({ about: topics, score: level / EASY });
  const now = new Date();
  const model = pickedWith ?? new Model(replay(store.read(), scope(), language.ranks), language.ranks);
  const blamed = blame(indexes.map(index => model.p(index, now)), level);
  /** @type {Map<number, string[]>} */
  const byScore = new Map();
  indexes.forEach((index, k) => {
    const score = Math.round((1 - blamed[k]) * 10) / 10;
    byScore.set(score, [...byScore.get(score) ?? [], wordRef(language, index)]);
  });
  for (const [score, refs] of byScore) {
    for (let i = 0; i < refs.length; i += 32) observe({ about: refs.slice(i, i + 32), score });
  }
}

revealButton.addEventListener('click', () => reveal());
for (const button of grades.querySelectorAll('button')) {
  button.addEventListener('click', () => grade(Number(/** @type {HTMLElement} */ (button).dataset.grade)));
}
document.addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]')) return;
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat || event.defaultPrevented) return;
  // Buttons handle Space and Enter themselves.
  if ((event.key === ' ' || event.key === 'Enter') && event.target instanceof HTMLButtonElement) return;
  if (!revealed && (event.key === ' ' || event.key === 'Enter') && !card.hidden) {
    event.preventDefault();
    reveal();
  } else if (revealed && ['1', '2', '3', '4'].includes(event.key)) {
    grade(Number(event.key) - 1);
  }
});

/** @type {ReturnType<typeof begin> | undefined} */
let session;
const translation = illustratedChoice(/** @type {HTMLFieldSetElement} */ (node('setup-gloss')), [], { required: true });
let activeTarget = '';
let activeGloss = '';
/** @type {{language: string, card: NonNullable<typeof current>, revealed: boolean} | undefined} */
let pendingCard;
void datasetSetup('target', () => {
  const changedGloss = activeGloss !== glosses.current;
  const target = slot('target').current;
  if (!session) session = begin();
  else if (activeTarget === target && changedGloss) {
    if (data && current) pendingCard = { language: data.meta.language, card: current, revealed };
    void session.reload();
  }
  activeTarget = target;
  activeGloss = glosses.current;
  state.set('gloss-for:' + target, activeGloss);
}, (id, linked, restoring) => {
  const requested = linked ? new URLSearchParams(location.hash.slice(1)).get('gloss') : null;
  const previous = restoring ? state.get('gloss-for:' + id) : translation.value;
  const learners = slot('target').option(id).learners ?? [];
  const { options, selected } = translationChoices(learners, glosses.options, [requested ?? '', previous ?? '', glosses.current]);
  translation.setOptions(options.map(datasetChoice));
  if (selected) translation.value = selected;
  const compatible = !requested || options.some(option => option.id === requested);
  node('pair-status').textContent = !options.length ? 'No translations are available for this language.'
    : compatible ? '' : 'The linked translation language is unavailable. Choose from the available languages.';
  return compatible;
}, () => [{ slot: glosses, id: translation.value }]);
