import assert from 'node:assert/strict';

async function setRange(frame, id, value) {
  await frame.locator(id).fill(String(value));
}

async function text(locator) {
  await locator.waitFor({ state: 'visible' });
  return ((await locator.textContent()) ?? '').trim();
}

async function point(marker) {
  const coordinates = await marker.evaluate(element => ['cx', 'cy'].map(name => {
    const value = element.getAttribute(name);
    return value?.trim() ? Number(value) : NaN;
  }));
  assert.ok(coordinates.every(Number.isFinite), 'Expected numeric circle coordinates');
  return coordinates;
}

async function readNumber(locator) {
  await locator.waitFor({ state: 'visible' });
  return parseFloat((await locator.textContent()) ?? '');
}

function near(actual, expected, tolerance = 1) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `Expected ${expected} ± ${tolerance}, got ${actual}`);
}

// Benchmark briefs for local view generation. They stay within theadoc's
// scope, practice and drills; visual intuition lives in viz.theadoc. A fixture
// with `view` names the checked-in view that passes its check, run as a control.
export const fixtures = {
  'times-tables': {
    brief: `Practise the times tables. Ask one product at a time as "a × b", with a
and b from 2 to 9, in a visible element id="question". Give a labeled number
input id="answer" and a button id="check". When the answer is right, show
"Correct" in id="feedback", add one to the visible count of right answers in
id="score", and ask a new product. When it is wrong, show "Try again" and keep
the question.`,
    async check(frame) {
      for (let round = 1; round <= 2; round++) {
        const [a, b] = (await text(frame.locator('#question'))).match(/\d+/g)?.map(Number) ?? [];
        assert.ok(a && b, 'Expected a product such as 7 × 8 in #question');
        await frame.locator('#answer').fill(String(a * b + 1));
        await frame.locator('#check').click();
        assert.doesNotMatch(await text(frame.locator('#feedback')), /^correct/i);
        assert.equal(await readNumber(frame.locator('#score')), round - 1);
        await frame.locator('#answer').fill(String(a * b));
        await frame.locator('#check').click();
        assert.match(await text(frame.locator('#feedback')), /^correct/i);
        assert.equal(await readNumber(frame.locator('#score')), round);
      }
    },
  },
  flashcards: {
    brief: `Practise German nouns with flashcards. Use the deck, in this order:
"der Hund" / "the dog", "die Katze" / "the cat", "das Haus" / "the house".
Show the front of the current card in id="front". A button id="reveal" shows
its back in id="back". Then the buttons id="again" and id="good" grade it:
"again" moves the card to the end of the deck, "good" removes it. Show how
many cards are left in id="remaining". When none are left, show a visible
element id="done".`,
    async check(frame) {
      const front = frame.locator('#front');
      const grade = async (button, card, left) => {
        await frame.locator('#reveal').click();
        assert.equal(await text(frame.locator('#back')), card);
        await frame.locator(button).click();
        assert.equal(await readNumber(frame.locator('#remaining')), left);
      };
      assert.equal(await text(front), 'der Hund');
      await grade('#again', 'the dog', 3);
      assert.equal(await text(front), 'die Katze');
      await grade('#good', 'the cat', 2);
      assert.equal(await text(front), 'das Haus');
      await grade('#good', 'the house', 1);
      assert.equal(await text(front), 'der Hund');
      await grade('#good', 'the dog', 0);
      await frame.locator('#done').waitFor({ state: 'visible' });
    },
  },
  rounding: {
    view: 'rounding',
    brief: `Practise rounding to the nearest tenth. Show a number with three
decimal places, from 1.210 to 9.999, in id="prompt". Offer four answer buttons
inside id="options": the number rounded to one decimal place, the other tenth
next to it, the number itself, and its whole-number part. When the learner
picks one, disable all four, set aria-pressed="true" on the pick, and show
"Correct." in id="feedback", or "The answer is X." with the right tenth. Then
show a button id="next" that asks a new number.`,
    async check(frame) {
      for (const pick of ['right', 'wrong']) {
        const prompt = await text(frame.locator('#prompt'));
        const thousandths = Math.round(Number(prompt) * 1000);
        assert.ok(Number.isFinite(thousandths), `Expected a number in #prompt, got ${prompt}`);
        const expected = ((Math.floor(thousandths / 100) + (thousandths % 100 >= 50 ? 1 : 0)) / 10).toFixed(1);
        const buttons = frame.locator('#options button');
        assert.equal(await buttons.count(), 4);
        const labels = (await buttons.allTextContents()).map(label => label.trim());
        assert.ok(labels.includes(expected), `Expected ${expected} among ${labels.join(', ')}`);
        await buttons.nth(pick === 'right' ? labels.indexOf(expected) : labels.findIndex(label => label !== expected)).click();
        const feedback = await text(frame.locator('#feedback'));
        if (pick === 'right') assert.match(feedback, /^correct/i);
        else assert.ok(feedback.includes(expected), `Expected the right answer in "${feedback}"`);
        assert.ok(await buttons.first().isDisabled(), 'Answered options should be disabled');
        await frame.locator('#next').click();
        assert.notEqual(await text(frame.locator('#prompt')), prompt);
      }
    },
  },
  'number-line': {
    brief: `Practise placing fractions on a number line from 0 to 1. Use SVG with
viewBox 0 0 600 120 and draw the line from x = 50 to x = 550. Ask for the
fractions 1/4, 2/3 and 3/5 in turn, shown in id="target". Give a draggable,
keyboard-accessible circle id="marker" with explicit numeric cx, and a labeled
range id="guess" from 0 to 1, step 0.01, that moves the marker. A button
id="submit" shows the distance between the guess and the fraction in
id="error", to two decimal places, and moves on to the next fraction.`,
    async check(frame) {
      const marker = frame.locator('#marker');
      for (const [target, guess, error] of [['1/4', 0.25, 0], ['2/3', 0.5, 0.17], ['3/5', 0.9, 0.3]]) {
        assert.equal((await text(frame.locator('#target'))).replace(/\s/g, ''), target);
        await setRange(frame, '#guess', guess);
        near((await point(marker))[0], 50 + 500 * guess);
        await frame.locator('#submit').click();
        near(await readNumber(frame.locator('#error')), error, 0.006);
      }
    },
  },
};
