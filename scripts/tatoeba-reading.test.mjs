import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EASY, GOT, MISSED, PARTLY, blame, counts, resolveFlemma, Model, replay } from '../src/views/tatoeba-reading/learner.mjs';
import { pick, predictions } from '../src/views/tatoeba-reading/scheduler.mjs';

const flemmas = ['casa', 'essere', 'gatto', 'il', 'mangiare', 'nuovo'];
const index = new Map(flemmas.map((flemma, i) => [flemma, i]));
const scope = { language: 'ita', aliases: { cassa: 'casa' }, index };
const ranks = [50, 2, 600, 1, 400, 900];
let counter = 0;

/** A hand-marked event, as recorded before sentence grades. @param {string} flemma @param {number} score @param {number} at @param {number} [sid] */
function event(flemma, score, at, sid = 1) {
  return {
    id: `e${++counter}`, at, data: { language: 'ita', sid, words: [{ word: flemma, score }] },
  };
}

/** A graded sentence. @param {string[]} words @param {number} grade @param {number} at @param {number} [sid] */
function graded(words, grade, at, sid = 1) {
  return { id: `e${++counter}`, at, data: { language: 'ita', sid, grade, words } };
}

/** A model at a fixed level. @param {any[]} events @param {number} known */
const at = (events, known) => new Model({ ...replay(events, scope, ranks), known }, ranks);

test('flemmas resolve through parsing aliases', () => {
  assert.equal(resolveFlemma(scope, 'casa'), 'casa');
  assert.equal(resolveFlemma(scope, 'cassa'), 'casa');
});

test('replay keeps language-specific word and sentence progress', () => {
  const day = 86400000;
  const events = [event('casa', 1, 0), event('cassa', 0, day), event('gatto', 1, 2 * day, 7)];
  const other = { id: 'foreign', at: 3 * day, data: { language: 'vie', sid: 1, words: [{ word: 'casa', score: 0 }] } };
  const progress = replay([...events, other], scope, ranks);
  assert.deepEqual([...progress.cards.keys()].sort(), [0, 2]);
  assert.equal(progress.cards.get(0)?.reps, 2);
  assert.equal(progress.seen.get(7), 2 * day);
  assert.equal(progress.sentences, 3);
});

test('the prior falls with rank around the level', () => {
  const model = at([], 500);
  const ps = flemmas.map((_, i) => model.prior(i));
  assert.ok(ps[3] > ps[0] && ps[0] > ps[4] && ps[4] > ps[2] && ps[2] > ps[5]);
  assert.ok(Math.abs(new Model({ ...replay([], scope, [500]), known: 500 }, [500]).prior(0) - 0.5) < 1e-9);
});

test('understanding allows one guessed word, all-known does not', () => {
  const { pAllKnown, pUnderstood } = predictions([1, 1, 0.4]);
  assert.ok(Math.abs(pAllKnown - 0.4) < 1e-9);
  assert.ok(pUnderstood > 0.8 && pUnderstood <= 1);
});

/** @param {number} sid @param {number[]} indexes */
const sentence = (sid, indexes) => ({ sid, text: 'x', owner: 'o', cheap: 0.5, llm: null,
  tokens: indexes.map((i, k) => [k, k + 1, i]) });

function corpus() {
  const sentences = [sentence(1, [3, 1, 4, 2, 5]), sentence(2, [3, 1, 4]), sentence(3, [3, 1, 2]), sentence(4, [3, 0, 1])];
  const byFlemma = new Map();
  sentences.forEach((s, position) => s.tokens.forEach(([, , i]) => byFlemma.set(i, [...(byFlemma.get(i) ?? []), position])));
  return { sentences, byFlemma };
}

test('the next sentence has at most one new word when one exists', () => {
  const { sentences, byFlemma } = corpus();
  const model = at([], 500);
  const choice = pick(model, sentences, byFlemma, { mode: 'i+1', random: () => 0, now: new Date(0) });
  assert.ok(choice);
  assert.ok(choice.nNew <= 1);
  assert.notEqual(choice.sentence.sid, 1, 'the sentence with two new words is not first');
});

test('due words come back', () => {
  const { sentences, byFlemma } = corpus();
  const day = 86400000;
  // "casa" was missed long ago, so it is due; sentence 4 is the only one with it.
  const model = at([event('casa', 0, 0, 99)], 500);
  const choice = pick(model, sentences, byFlemma, { mode: 'i+1', random: () => 0, now: new Date(30 * day) });
  assert.equal(choice?.sentence.sid, 4);
  assert.equal(choice?.nDue, 1);
});

test('recently read sentences are not repeated', () => {
  const { sentences, byFlemma } = corpus();
  const model = at([event('il', 1, 0, 2), event('il', 1, 0, 3), event('il', 1, 0, 4)], 500);
  const choice = pick(model, sentences, byFlemma, { mode: 'small-corpus', random: () => 0, now: new Date(1000) });
  assert.equal(choice?.sentence.sid, 1);
});

test('recent vocabulary boosts eligible whole-phrase matches with accents intact', () => {
  const model = at([], 500);
  const sentences = [
    { ...sentence(1, [0]), text: 'Xin chao!' },
    { ...sentence(2, [0]), text: 'Xin chàox!' },
    { ...sentence(3, [0]), text: 'Xin chào!' },
  ];
  const options = { mode: 'small-corpus', random: () => 0, practiced: [{ tag: 'xin chào', score: 1 }] };
  assert.equal(pick(model, sentences, new Map(), options)?.sentence.sid, 3);
  assert.equal(pick(model, sentences, new Map(), { ...options, exclude: new Set([3]) })?.sentence.sid, 1);
});

test('translation choices preserve a compatible preference when two packs are available', async () => {
  const { translationChoices } = await import('../src/views/tatoeba-reading/languages.mjs');
  const english = { id: 'tatoeba-gloss-eng' };
  const german = { id: 'tatoeba-gloss-deu' };
  assert.deepEqual(translationChoices(['eng', 'deu'], [english, german], [german.id]), {
    options: [english, german], selected: german.id,
  });
  assert.deepEqual(translationChoices(['eng'], [english, german], [german.id]), {
    options: [english], selected: english.id,
  });
  assert.deepEqual(translationChoices(['fra'], [english, german], []), {
    options: [], selected: undefined,
  });
});

test('the count of unknown words follows the word probabilities', () => {
  const d = counts([1, 0.5, 0]);
  assert.deepEqual(d.map(x => Math.round(x * 100) / 100), [0, 0.5, 0.5, 0]);
  assert.ok(Math.abs(counts([0.9, 0.8, 0.7, 0.6]).reduce((a, b) => a + b) - 1) < 1e-9);
});

test('a partly understood sentence blames its least likely word', () => {
  const q = blame([0.99, 0.95, 0.2], PARTLY);
  assert.ok(q[2] > 0.6, 'the rare word is blamed');
  assert.ok(q[0] < 0.2 && q[1] < 0.2, 'the common words are cleared');
  assert.deepEqual(blame([0.99, 0.2], EASY), [0, 0]);
});

test('sentence grades move the level', () => {
  const day = 86400000;
  // Ranks 400–900: rare enough that the level decides them.
  const words = ['mangiare', 'casa', 'gatto', 'nuovo'];
  const easy = replay(Array.from({ length: 12 }, (_, i) => graded(words, EASY, i * day, i)), scope, ranks);
  const missed = replay(Array.from({ length: 12 }, (_, i) => graded(words, MISSED, i * day, i)), scope, ranks);
  const start = replay([], scope, ranks);
  assert.ok(easy.known > 900, `easy sentences raise the level (${easy.known})`);
  assert.ok(missed.known < start.known, `missed sentences lower it (${missed.known} < ${start.known})`);
});

test('easy rates every word easy, a missed sentence reviews only the blamed words', () => {
  const easy = replay([graded(['il', 'gatto'], EASY, 0)], scope, ranks);
  assert.deepEqual([...easy.cards.keys()].sort(), [2, 3]);
  const good = replay([graded(['il', 'gatto'], GOT, 0)], scope, ranks);
  assert.ok(easy.cards.get(2).stability > good.cards.get(3).stability, 'easy cards last longer than good ones');
  const missed = replay([graded(['il', 'essere', 'gatto', 'nuovo'], MISSED, 0)], scope, ranks);
  assert.equal(missed.cards.get(3)?.lapses ?? 0, 0, 'a frequent word is not blamed');
  assert.ok(missed.cards.has(5), 'a rare word is reviewed');
});

test('hand-marked events still review their words and inform the level', () => {
  const marked = replay([event('nuovo', 1, 0), event('gatto', 1, 0, 2), event('mangiare', 1, 0, 3)], scope, ranks);
  assert.equal(marked.cards.get(5)?.reps, 1);
  assert.ok(marked.known > replay([], scope, ranks).known, 'known rare words raise the level');
});
