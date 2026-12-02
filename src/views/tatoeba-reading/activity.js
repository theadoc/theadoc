import { translationChoices } from './languages.mjs';
import { datasetChoice, datasetSetup, illustratedChoice } from 'theadoc';
import { progress as store, datasetPicker, datasetSession, loadProblem, recentTags, rememberTags, slot, state } from 'theadoc';
import { Model, replay } from './learner.mjs';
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
 *   learner: string,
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
const placement = /** @type {HTMLDialogElement} */ (node('placement'));
node('cancel-placement').onclick = () => placement.close();
const changeLevel = node('change-level');
const glossNode = node('gloss');
const markHint = node('mark-hint');
const translationCredits = node('translation-credits');
const sources = /** @type {HTMLDetailsElement} */ (node('sources'));

const LEVELS = [[0, 'None yet'], [500, 'About 500'], [1000, 'About 1,000'], [2000, 'About 2,000'], [3000, '3,000 or more']];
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
let revealed = false;
/** @type {Set<number>} */
let unknown = new Set();

function setStatus(text = '') {
  statusNode.textContent = text;
}


function scope() {
  if (!data) throw new Error('No language loaded');
  return { language: data.meta.language, aliases: data.aliases, index: data.index };
}

function model() {
  if (!data) throw new Error('No language loaded');
  return new Model(replay(store.read(), scope()), data.ranks, Number(scoped?.get('placement') ?? 0));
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
        if (previous.revealed) {
          reveal();
          unknown = previous.unknown;
          for (const word of sentenceNode.querySelectorAll('.word')) {
            const indexes = /** @type {HTMLElement} */ (word).dataset.flemmas?.split(',') ?? [];
            const marked = indexes.some(index => unknown.has(Number(index)));
            word.classList.toggle('unknown', marked);
            word.setAttribute('aria-pressed', String(marked));
          }
        }
        return;
      }
      await next();
      if (!signal.aborted && current) setStatus('This sentence has a translation in the selected language. The previous sentence did not.');
      return;
    }
    if (state.get('placement') === undefined && language.meta.mode !== 'small-corpus') askPlacement();
    else await next();
  },
  onStatus(status) {
    if (status.state === 'loading') {
      data = current = undefined;
      placement.close();
      card.hidden = revealButton.hidden = grades.hidden = changeLevel.hidden = true;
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

function askPlacement(required = true) {
  if (!data) return;
  const meta = data.meta;
  if (required) card.hidden = revealButton.hidden = grades.hidden = changeLevel.hidden = true;
  node('placement-language').textContent = meta.name;
  node('placement-options').replaceChildren(...LEVELS.map(([known, label]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = /** @type {string} */ (label);
    button.onclick = () => {
      scoped?.set('placement', known);
      placement.close();
      void next();
    };
    return button;
  }));
  node('cancel-placement').hidden = required;
  placement.oncancel = event => { if (required) event.preventDefault(); };
  if (!placement.open) placement.showModal();
  setStatus();
}

async function next() {
  if (!data) return;
  const signal = session?.signal;
  const learner = model();
  const [, practiced] = await Promise.all([
    loadBands(neededBands(learner)),
    data.meta.language === 'vie' ? recentTags({ signal: 'practiced' }) : [],
  ]);
  if (signal?.aborted || !data) return;
  current = pick(learner, data.sentences, data.byFlemma, { mode: data.meta.mode, practiced });
  progress(learner);
  if (!current) {
    card.hidden = revealButton.hidden = grades.hidden = true;
    setStatus('No sentences left for now. Come back when words are due.');
    return;
  }
  present(current.sentence);
}

/** @param {Model} learner */
function progress(learner) {
  const now = new Date();
  const due = [...learner.cards.keys()].filter(index => learner.due(index, now)).length;
  node('progress').textContent = `${learner.cards.size} words tracked · ${due} due · ${learner.sentences} sentences read`;
}

/** Splits the text into plain runs and words, one element per distinct span. @param {Sentence} sentence */
function render(sentence) {
  /** @type {Map<string, number[]>} */
  const spans = new Map();
  for (const [start, end, index] of sentence.tokens) {
    const key = `${start}:${end}`;
    spans.set(key, [...(spans.get(key) ?? []), index]);
  }
  const ordered = [...spans].map(([key, indexes]) => {
    const [start, end] = key.split(':').map(Number);
    return { start, end, indexes };
  }).sort((a, b) => a.start - b.start);
  const parts = [];
  let cursor = 0;
  for (const { start, end, indexes } of ordered) {
    if (start < cursor) continue;
    if (start > cursor) parts.push(document.createTextNode(sentence.text.slice(cursor, start)));
    const word = document.createElement('span');
    word.className = 'word';
    word.textContent = sentence.text.slice(start, end);
    word.dataset.flemmas = indexes.join(',');
    word.dataset.gloss = sentence.tokens.filter(token => token[0] === start).map(token => token[3]).filter(Boolean).join(' ');
    parts.push(word);
    cursor = end;
  }
  if (cursor < sentence.text.length) parts.push(document.createTextNode(sentence.text.slice(cursor)));
  sentenceNode.replaceChildren(...parts);
}

/** @param {Sentence} sentence */
function present(sentence) {
  revealed = false;
  unknown = new Set();
  render(sentence);
  sentenceNode.classList.remove('marking');
  node('translations').replaceChildren();
  glossNode.textContent = '';
  answer.hidden = grades.hidden = true;
  card.hidden = revealButton.hidden = changeLevel.hidden = false;
  markHint.hidden = true;
  translationCredits.replaceChildren();
  sources.open = false;
  changeLevel.hidden = data?.meta.mode === 'small-corpus';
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
  for (const word of sentenceNode.querySelectorAll('.word')) {
    word.setAttribute('role', 'button');
    word.setAttribute('tabindex', '0');
    word.setAttribute('aria-pressed', 'false');
  }
  sentenceNode.classList.add('marking');
  const revealHadFocus = document.activeElement === revealButton;
  revealButton.hidden = true;
  answer.hidden = grades.hidden = false;
  const firstWord = /** @type {HTMLElement | null} */ (sentenceNode.querySelector('.word'));
  markHint.hidden = !firstWord;
  if (revealHadFocus) sentenceNode.focus({ preventScroll: true });
}

/** @param {HTMLElement} word */
function toggle(word) {
  if (!revealed) return;
  const indexes = (word.dataset.flemmas ?? '').split(',').filter(Boolean).map(Number);
  const marked = !word.classList.contains('unknown');
  word.classList.toggle('unknown', marked);
  word.setAttribute('aria-pressed', String(marked));
  for (const index of indexes) {
    if (marked) unknown.add(index);
    else unknown.delete(index);
  }
  glossNode.textContent = data?.meta.mode === 'small-corpus' && word.dataset.gloss
    ? `${word.textContent} ≈ ${word.dataset.gloss} (English, aligned automatically)`
    : '';
}

/** @param {number} score */
function grade(score) {
  if (!current || !revealed || !data) return;
  const { meta, flemmas } = data;
  if (meta.language === 'vie' && unknown.size) {
    rememberTags([...unknown].map(index => flemmas[index][0].replaceAll('_', ' ')), { signal: 'struggled', weight: 1 });
  }
  const words = unknown.size || score > 0
    ? flemmasOf(current.sentence).map(index => ({ word: flemmas[index][0], score: Number(!unknown.has(index)) }))
    : [];
  const event = store.append({ language: meta.language, sid: current.sentence.sid, score, words });
  const log = /** @type {unknown[]} */ (scoped?.get('predictions') ?? []);
  log.push({ event: event.id, pAllKnown: round(current.pAllKnown), pUnderstood: round(current.pUnderstood),
    nNew: current.nNew, unknown: unknown.size, score });
  scoped?.set('predictions', log.slice(-PREDICTIONS));
  revealed = false;
  current = undefined;
  if (card.contains(document.activeElement)) node('reading').focus({ preventScroll: true });
  card.hidden = grades.hidden = changeLevel.hidden = true;
  setStatus('Loading…');
  const signal = session?.signal;
  void next().catch(() => {
    if (signal?.aborted) return;
    setStatus('Could not load the next sentence.');
  });
}

/** @param {number} value */
const round = value => Math.round(value * 1e4) / 1e4;

sentenceNode.addEventListener('click', event => {
  const word = /** @type {HTMLElement} */ (event.target).closest('.word');
  if (word instanceof HTMLElement) toggle(word);
});
sentenceNode.addEventListener('keydown', event => {
  const word = /** @type {HTMLElement} */ (event.target).closest('.word');
  if (word instanceof HTMLElement && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    toggle(word);
  }
});
revealButton.addEventListener('click', () => reveal());
for (const button of grades.querySelectorAll('button')) {
  button.addEventListener('click', () => grade(Number(/** @type {HTMLElement} */ (button).dataset.grade)));
}
changeLevel.addEventListener('click', () => askPlacement(false));
document.addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]')) return;
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat || event.defaultPrevented) return;
  const onWord = /** @type {HTMLElement} */ (event.target).closest?.('.word');
  // Buttons and words handle Space and Enter themselves.
  if ((event.key === ' ' || event.key === 'Enter') && (event.target instanceof HTMLButtonElement || onWord)) return;
  if (!revealed && (event.key === ' ' || event.key === 'Enter') && !card.hidden) {
    event.preventDefault();
    reveal();
  } else if (revealed && ['1', '2', '3'].includes(event.key)) {
    grade([0, 0.5, 1][Number(event.key) - 1]);
  }
});

/** @type {ReturnType<typeof begin> | undefined} */
let session;
const translation = illustratedChoice(/** @type {HTMLFieldSetElement} */ (node('setup-gloss')), [], { required: true });
let activeTarget = '';
let activeGloss = '';
/** @type {{language: string, card: NonNullable<typeof current>, revealed: boolean, unknown: Set<number>} | undefined} */
let pendingCard;
void datasetSetup('target', () => {
  const changedGloss = activeGloss !== glosses.current;
  const target = slot('target').current;
  if (!session) session = begin();
  else if (activeTarget === target && changedGloss) {
    if (data && current) pendingCard = { language: data.meta.language, card: current, revealed, unknown };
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
