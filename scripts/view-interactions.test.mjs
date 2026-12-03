import assert from 'node:assert/strict';
import test from 'node:test';
import { validateInteractionMarkup, validateInteractions } from '../src/view-interactions.mjs';

const direct = { setup: 'none', settings: 'none' };

test('every activity explicitly chooses its interaction modes', () => {
  assert.throws(() => validateInteractions({ setup: 'none' }), /explicit settings/);
  assert.throws(() => validateInteractions({ ...direct, setup: 'inline' }), /explicit setup/);
  assert.doesNotThrow(() => validateInteractions(direct));
});

test('inline settings and reopenable panels require reachable markup', () => {
  assert.throws(() => validateInteractionMarkup({ ...direct, settings: 'inline' }, '<label>Hints</label>'), /markup/);
  assert.doesNotThrow(() => validateInteractionMarkup({ ...direct, settings: 'inline' }, '<label data-vizint-settings-inline>Hints</label>'));
  const panel = { ...direct, settings: 'panel' };
  const dialog = '<dialog id="prefs" data-vizint-settings><h2>Settings</h2><button data-vizint-close>Close</button></dialog>';
  assert.throws(() => validateInteractionMarkup(panel, dialog), /trigger/);
  assert.throws(() => validateInteractionMarkup(panel, dialog +
    '<button data-vizint-open-settings aria-controls="wrong">Settings</button>'), /aria-controls/);
  assert.doesNotThrow(() => validateInteractionMarkup(panel, dialog +
    '<button data-vizint-open-settings aria-controls="prefs">Settings</button>'));
});

test('a setup screen needs a submit action', () => {
  const setup = { ...direct, setup: 'screen' };
  const trigger = '<button data-vizint-open-setup aria-controls="setup">Setup</button>';
  assert.throws(() => validateInteractionMarkup(setup, trigger + '<dialog data-vizint-setup id="setup"></dialog>'), /submit/);
  assert.doesNotThrow(() => validateInteractionMarkup(setup, trigger +
    '<dialog data-vizint-setup id="setup"><button type="submit">Start</button></dialog>'));
});
