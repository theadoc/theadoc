import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { validateInteractionMarkup, validateInteractions } from '../src/view-interactions.mjs';
import { activityFrame } from './activity-frame.mjs';
import { embedInstructionIllustration } from './activity-instructions.mjs';

const direct = { setup: 'none', howTo: 'none', settings: 'none' };

test('every activity explicitly chooses its interaction modes', () => {
  assert.throws(() => validateInteractions({ setup: 'none', howTo: 'none' }), /explicit settings/);
  assert.throws(() => validateInteractions({ ...direct, setup: 'inline' }), /explicit setup/);
  assert.doesNotThrow(() => validateInteractions(direct));
});

test('inline guidance and reopenable panels require reachable markup', () => {
  assert.throws(() => validateInteractionMarkup({ ...direct, howTo: 'inline' }, '<p>Help</p>'), /markup/);
  const panel = { ...direct, howTo: 'panel' };
  const paragraph = '<p data-vizint-how-to-inline>Drag the point.</p>';
  const dialog = `<dialog id="guide" data-vizint-how-to><h2>Help</h2>${paragraph}<button data-vizint-close>Close</button></dialog>`;
  assert.throws(() => validateInteractionMarkup(panel, dialog), /trigger/);
  assert.throws(() => validateInteractionMarkup(panel, dialog +
    '<button data-vizint-open-how-to aria-controls="wrong">Help</button>'), /aria-controls/);
  assert.doesNotThrow(() => validateInteractionMarkup(panel, dialog +
    '<button data-vizint-open-how-to aria-controls="guide">Help</button>'));
  assert.throws(() => validateInteractionMarkup(panel, dialog.replace(paragraph, paragraph + '<input>') +
    '<button data-vizint-open-how-to aria-controls="guide">Help</button>'), /only a heading/);
});

test('instructions are plain text and live inside required setup', () => {
  const inline = { ...direct, howTo: 'inline' };
  const setup = { ...inline, setup: 'screen' };
  const paragraph = '<p data-vizint-how-to-inline>Drag the point.</p>';
  const dialog = '<button data-vizint-open-setup aria-controls="setup">Setup</button>' +
    '<dialog data-vizint-setup id="setup"><button type="submit">Start</button></dialog>';
  assert.throws(() => validateInteractions({ ...setup, howTo: 'panel' }), /inside the setup/);
  assert.throws(() => validateInteractionMarkup(setup, dialog + paragraph), /inside the setup/);
  assert.doesNotThrow(() => validateInteractionMarkup(setup, dialog.replace('</dialog>', paragraph + '</dialog>')));
  assert.throws(() => validateInteractionMarkup(inline, paragraph.replace('point', '<b>point</b>')), /plain text/);
  const illustrated = paragraph.replace('<p ', '<p data-vizint-illustration="guide.png" data-vizint-annotation="arrows.svg" ');
  assert.doesNotThrow(() => validateInteractionMarkup(inline, illustrated));
  assert.throws(() => validateInteractionMarkup(inline, illustrated.replace(' data-vizint-illustration="guide.png"', '')), /requires a PNG/);
  assert.throws(() => validateInteractionMarkup(inline, illustrated.replace('guide.png', '../guide.png')), /local .png file/);
});

test('standalone frames embed the PNG and overlay when supplied', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'theadoc-instructions-'));
  try {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uUAAAAASUVORK5CYII=';
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0L1 1"/></svg>';
    await Promise.all([
      writeFile(join(folder, 'guide.png'), png, 'base64'),
      writeFile(join(folder, 'guide.svg'), svg),
    ]);
    const paragraph = '<p data-vizint-how-to-inline>Drag the point.</p>';
    assert.deepEqual(await embedInstructionIllustration(paragraph, folder), { markup: paragraph });
    const markup = paragraph.replace('<p ', '<p data-vizint-illustration="guide.png" data-vizint-annotation="guide.svg" ');
    const compiled = await embedInstructionIllustration(markup, folder);
    const frame = activityFrame({ ...compiled, title: 'Guide', common: '', styles: '', code: '' });
    assert.match(frame, /img-src data:/);
    assert.ok(frame.includes(`data:image/png;base64,${png}`));
    assert.ok(frame.includes(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
