import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flemmaOf, Model, replay } from '../src/views/tatoeba-reading/learner.mjs';
import { pick, predictions } from '../src/views/tatoeba-reading/scheduler.mjs';

const app = 'example.thia.vizint';
const prefix = `key:${app}:word/ita/`;
const flemmas = ['casa', 'essere', 'gatto', 'il', 'mangiare', 'nuovo'];
const index = new Map(flemmas.map((flemma, i) => [flemma, i]));
const scope = { app, language: 'ita', prefix, aliases: { cassa: 'casa' }, index };
const ranks = [50, 2, 600, 1, 400, 900];
let counter = 0;

/** @param {string} flemma @param {number} score @param {number} at @param {number} [sid] */
function event(flemma, score, at, sid = 1) {
  return {
    kind: 'learning-event', id: `e${String(++counter).padStart(4, '0')}`, type: 'attempt', occurredAtMs: at, score,
    origin: { app, activity: `tatoeba-reading/ita/sentence/${sid}` },
    targets: [{ kind: 'fact', id: `${prefix}${flemma}/recognize` }],
  };
}

test('fact ids map to flemmas through aliases', () => {
  assert.equal(flemmaOf(scope, `${prefix}casa/recognize`), 'casa');
  assert.equal(flemmaOf(scope, `${prefix}cassa/recognize`), 'casa');
  assert.equal(flemmaOf(scope, `key:${app}:word/vie/casa/recognize`), undefined);
});

test('replay is deterministic and ignores other apps, languages and duplicates', () => {
  const day = 86400000;
  const events = [event('casa', 1, 0), event('cassa', 0, day), event('gatto', 1, 2 * day, 7)];
  const foreign = { ...event('casa', 0, 3 * day), origin: { app: 'org.other', activity: 'tatoeba-reading/ita/sentence/1' } };
  const other = { ...event('casa', 0, 3 * day), origin: { app, activity: 'tatoeba-reading/vie/sentence/1' } };
  const a = replay([...events, events[0], foreign, other], scope);
  const b = replay([...events].reverse(), scope);
  assert.deepEqual([...a.cards.keys()].sort(), [0, 2]);
  assert.equal(a.cards.get(0)?.reps, 2, 'the aliased key counts for its new flemma');
  assert.deepEqual(a.cards.get(0), b.cards.get(0));
  assert.equal(a.seen.get(7), 2 * day);
});

test('the prior falls with rank around the placement level', () => {
  const model = new Model(replay([], scope), ranks, 500);
  const ps = flemmas.map((_, i) => model.prior(i));
  assert.ok(ps[3] > ps[0] && ps[0] > ps[4] && ps[4] > ps[2] && ps[2] > ps[5]);
  assert.ok(Math.abs(new Model(replay([], scope), [500], 500).prior(0) - 0.5) < 1e-9);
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
  const model = new Model(replay([], scope), ranks, 500);
  const choice = pick(model, sentences, byFlemma, { mode: 'i+1', random: () => 0, now: new Date(0) });
  assert.ok(choice);
  assert.ok(choice.nNew <= 1);
  assert.notEqual(choice.sentence.sid, 1, 'the sentence with two new words is not first');
});

test('due words come back', () => {
  const { sentences, byFlemma } = corpus();
  const day = 86400000;
  // "casa" was missed long ago, so it is due; sentence 4 is the only one with it.
  const model = new Model(replay([event('casa', 0, 0, 99)], scope), ranks, 500);
  const choice = pick(model, sentences, byFlemma, { mode: 'i+1', random: () => 0, now: new Date(30 * day) });
  assert.equal(choice?.sentence.sid, 4);
  assert.equal(choice?.nDue, 1);
});

test('recently read sentences are not repeated', () => {
  const { sentences, byFlemma } = corpus();
  const model = new Model(replay([event('il', 1, 0, 2), event('il', 1, 0, 3), event('il', 1, 0, 4)], scope), ranks, 500);
  const choice = pick(model, sentences, byFlemma, { mode: 'small-corpus', random: () => 0, now: new Date(1000) });
  assert.equal(choice?.sentence.sid, 1);
});
