import assert from 'node:assert/strict';
import test from 'node:test';
import { validateInteractionMarkup, validateInteractions } from '../src/view-interactions.mjs';

const direct = { setup: 'none', howTo: 'none', settings: 'none' };

test('every activity explicitly chooses its interaction modes', () => {
  assert.throws(() => validateInteractions({ setup: 'none', howTo: 'none' }), /explicit settings/);
  assert.throws(() => validateInteractions({ ...direct, setup: 'inline' }), /explicit setup/);
  assert.doesNotThrow(() => validateInteractions(direct));
});

test('inline guidance and reopenable panels require reachable markup', () => {
  assert.throws(() => validateInteractionMarkup({ ...direct, howTo: 'inline' }, '<p>Help</p>'), /markup/);
  const panel = { ...direct, howTo: 'panel' };
  const dialog = '<dialog id="guide" data-vizint-how-to></dialog>';
  assert.throws(() => validateInteractionMarkup(panel, dialog), /trigger/);
  assert.throws(() => validateInteractionMarkup(panel, dialog +
    '<button data-vizint-open-how-to aria-controls="wrong">Help</button>'), /aria-controls/);
  assert.doesNotThrow(() => validateInteractionMarkup(panel, dialog +
    '<button data-vizint-open-how-to aria-controls="guide">Help</button>'));
});
