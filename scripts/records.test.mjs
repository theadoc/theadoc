// The app's record calls (src/app/entities/records), on a real Olymp replica with an
// in-memory store. Ported from theadoc-desktop's tests/test_store.py and
// tests/test_cards.py, which checked the Python store these calls replace.
// Images now live in each record's Olymp files, so an image belongs to the
// record that references it instead of a shared table.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { gestalts, root as core } from './gestalts.mjs';
import { artifactFor } from '../src/app/entities/records/academic.mjs';
import { render } from '../src/app/entities/records/bibtex.mjs';
import { callRecords } from '../src/app/entities/records/replica.mjs';
import { CARD_KEYS } from '../src/app/entities/records/store.mjs';

const sdk = await import(pathToFileURL(new URL('../dist/olymp/client.js', import.meta.url).pathname).href);
const { check } = await gestalts();
const IMAGE = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=';
const AT = 1765440000000;
const uuid = () => crypto.randomUUID();
const example = async path => JSON.parse(await readFile(new URL(`examples/${path}`, core), 'utf8'));

/** A signed-out replica on an in-memory store, and the calls pages make on it. */
async function workspace() {
  const session = {
    origin: 'local:', account: { id: uuid() },
    key: await crypto.subtle.importKey('raw', crypto.getRandomValues(new Uint8Array(32)), 'HKDF', false, ['deriveBits']),
  };
  let state, tail = Promise.resolve();
  const chunks = new Map();
  const replica = new sdk.Replica(session, {
    scope: JSON.stringify([session.origin, session.account.id]),
    state: async () => structuredClone(state),
    save: async next => { state = structuredClone(next); },
    chunk: async id => chunks.get(id)?.slice(),
    saveChunk: async (id, bytes) => chunks.set(id, bytes.slice()),
    lock: work => { const next = tail.then(work); tail = next.catch(() => {}); return next; },
  });
  const call = (method, ...args) => callRecords(replica, sdk, method, args);
  /** Writes records as another device would, files and all. */
  const put = async (value, attachments = []) => replica.put(sdk.recordKey(value), value, attachments);
  const get = async (kind, id) => sdk.entries(await replica.records())
    .find(group => group.key === sdk.recordKey({ kind, id }))?.versions.find(version => !version.deleted)?.value ?? null;
  return { call, put, get, replica };
}

test('records: a note headline uses its title or the start of its text, without rewriting the text', async () => {
  const { call } = await workspace();
  const key = uuid();
  const original = '\n> First observation\n\nBody';
  await call('saveNote', key, original, true);
  assert.equal((await call('listNotes'))[0].title, 'First observation');
  const updated = await call('saveNote', key, { title: 'Explicit title', aliases: ['nick'] });
  assert.equal(updated.text, original);
  assert.equal((await call('listNotes', 'nick'))[0].title, 'Explicit title');
  await call('saveNote', key, { title: '' });
  assert.equal((await call('listNotes'))[0].title, 'First observation');
});

test('records: note patch, search, links, images, delete and restore', async () => {
  const { call, put, get } = await workspace();
  const first = uuid(), second = uuid();
  await call('saveNote', first, '# Rounding\n\n**Practice** example.', true);
  await call('saveNote', second, 'Another note', true);
  await put({ ...await get('note', first), futureField: { keep: true } });
  const linked = await call('link', first, 'note', second);
  assert.equal(linked.related[0].label, 'Another note');
  const [attached] = (await call('attachImage', first, 'pixel.png', IMAGE)).attachments;
  assert.deepEqual((await call('attachImage', first, 'again.png', IMAGE)).attachments.map(ref => ref.id), [attached.id],
    'the same picture twice on one note stays one attachment');

  const note = await call('saveNote', first, '# Rounding\n\nUpdated.');
  assert.deepEqual(note.futureField, { keep: true });
  assert.deepEqual(note.attachments, [attached]);
  assert.deepEqual(note.related, linked.related);
  assert.deepEqual(await call('listNotes', 'ROUNDING'), [{ id: first, title: 'Rounding' }]);
  const uri = await call('getImage', attached.id);
  assert.equal(uri, `data:image/png;base64,${IMAGE}`);

  await call('deleteNote', second);
  assert.equal((await call('getNote', first)).related[0].label, null);
  await call('detachImage', first, attached.id);
  await assert.rejects(call('getImage', attached.id), /unavailable/u);
  const [pictured] = (await call('attachImage', first, 'pixel.png', IMAGE)).attachments;
  const removed = await call('deleteNote', first);
  assert.equal(await call('getNote', first), null);
  await assert.rejects(call('getImage', pictured.id), /unavailable/u);
  await call('restoreRecord', removed.record, removed.images);
  assert.equal((await call('getNote', first)).text, '# Rounding\n\nUpdated.');
  assert.equal(await call('getImage', pictured.id), uri);
  await assert.rejects(call('restoreRecord', removed.record, removed.images), /exists again/u);
  await assert.rejects(call('restoreRecord', { kind: 'learning-event', id: 'x' }), /cannot be restored/u);
});

test('records: lists come from list-* tags, and renaming merges them and patches titles', async () => {
  const { call } = await workspace();
  const [milk, bread, novel, stray] = [uuid(), uuid(), uuid(), uuid()];
  await call('saveNote', milk, { title: 'Milk', tags: ['list-grocery-items', 'food'] }, true);
  await call('saveNote', bread, { text: '# Bread', tags: ['list-grocery-items'] }, true);
  await call('saveNote', novel, { title: 'Dune', tags: ['list-books-to-read', 'list-grocery-items'] }, true);
  await call('saveNote', stray, { text: 'x', tags: ['list-', 'List-Caps', 'list-bad--tag', 'listing'] }, true);
  const lists = await call('listLists');
  assert.deepEqual(lists.map(entry => entry.title), ['Books To Read', 'Grocery Items']);
  const groceries = lists[1];
  assert.deepEqual(new Set(groceries.notes.map(note => note.id)), new Set([milk, bread, novel]));
  assert.deepEqual(groceries.notes.find(note => note.id === bread), { id: bread, title: '', label: 'Bread' });

  // Renaming onto an existing list merges; the tag appears once.
  const merged = await call('saveList', 'list-grocery-items', '  Books to read! ', [
    { id: milk, title: 'Oat milk' }, { id: bread, title: '' }, { id: novel, title: 'Dune' }]);
  assert.deepEqual(merged.map(entry => entry.tag), ['list-books-to-read']);
  assert.deepEqual((await call('getNote', milk)).tags, ['list-books-to-read', 'food']);
  assert.equal((await call('getNote', milk)).title, 'Oat milk');
  assert.deepEqual((await call('getNote', novel)).tags, ['list-books-to-read']);
  assert.ok(!('title' in await call('getNote', bread)));

  await assert.rejects(call('saveList', 'list-books-to-read', ' !! ', []), /title/u);
  await assert.rejects(call('saveList', 'list-grocery-items', 'Gone', []), /no longer exists/u);
  await assert.rejects(call('saveList', 'list-books-to-read', 'Books', [{ id: stray, title: 'Not a member' }]), /left this list/u);
  assert.deepEqual((await call('getNote', stray)).tags, ['list-', 'List-Caps', 'list-bad--tag', 'listing']);
});

test('records: a goal starts, gathers progress and gives way to the next', async () => {
  const { call } = await workspace();
  assert.equal(await call('getGoal'), null);
  const [first, a, b, second] = [uuid(), uuid(), uuid(), uuid()];
  await call('startGoal', first, ' Read 100 papers ', 100);
  await call('addProgress', a, first, 'Attention is all you need', '2026-11-23T09:00:00+01:00');
  let goal = await call('addProgress', b, first, 'BERT', '2026-11-30T14:05:12+01:00');
  assert.equal(goal.content, 'Read 100 papers');
  assert.equal(goal.target, 100);
  assert.deepEqual(goal.progress.map(entry => entry.id), [b, a]);
  assert.equal((await call('getNote', b)).related[0].id, first);

  goal = await call('startGoal', second, 'Write a thesis chapter', 25);
  assert.deepEqual([goal.id, goal.target, goal.progress], [second, 25, []]);
  assert.deepEqual((await call('getNote', first)).tags, ['goal-past']);

  await assert.rejects(call('startGoal', uuid(), '  ', 10));
  await assert.rejects(call('startGoal', uuid(), 'x', 0));
  await assert.rejects(call('addProgress', uuid(), second, 'x', 'yesterday'));
  await assert.rejects(call('addProgress', uuid(), first, 'x', '2026-11-30T14:05:12+01:00'));
  assert.equal((await call('getGoal')).id, second);
});

test('records: the Zettelkasten reports inconsistent placements', async () => {
  const { call, put, get } = await workspace();
  const place = (id, relation = 'follows') => ({ kind: 'note', id, relation });
  for (const [id, fields] of Object.entries({
    root: { tags: ['zettelkasten-root'], related: [place('unplaced')] },
    zroot: { tags: ['zettelkasten-root'] },
    first: { related: [place('root'), place('unplaced')] },
    second: { tags: ['no-zettelkasten'], related: [place('root')] },
    branch: { related: [place('root', 'branches from')] },
    cycle1: { related: [place('cycle2')] },
    cycle2: { related: [place('cycle1', 'branches from')] },
    dangling: { related: [place('missing')] },
    downstream: { related: [place('dangling')] },
    excluded: { tags: ['no-zettelkasten'] },
    onExcluded: { related: [place('excluded')] },
    unplaced: {},
    onUnplaced: { related: [place('unplaced')] },
  })) await put({ kind: 'note', id, text: id, ...fields });

  const outline = await call('zettelkasten');
  assert.deepEqual(outline.rows, ['root', 'branch', 'first', 'second']);
  const rows = Object.fromEntries(outline.entries.map(entry => [entry.id, entry]));
  assert.equal(rows.branch.depth, 1);
  assert.equal(rows.second.depth, 0);
  assert.equal(rows.downstream.status, 'floating');
  assert.equal(rows.cycle2.status, 'floating');
  const marks = Object.fromEntries(Object.values(rows).filter(row => row.marks.length)
    .map(row => [row.id, new Set(row.marks.map(mark => mark.kind))]));
  assert.deepEqual(marks, {
    root: new Set(['rootPlaced']), zroot: new Set(['extraRoot']), first: new Set(['placedTwice']),
    second: new Set(['fork', 'excludedPlaced']), cycle1: new Set(['cycle']), dangling: new Set(['parentMissing']),
    onExcluded: new Set(['parentExcluded']), onUnplaced: new Set(['parentUnplaced']),
  });

  await assert.rejects(call('placeNote', 'first', 'branches from', 'first'), /cycle/u);
  await assert.rejects(call('placeNote', 'unplaced', 'follows', 'root'), /already follows/u);
  await call('link', 'branch', 'note', 'root');
  await call('link', 'branch', 'note', 'root', true);
  assert.deepEqual((await get('note', 'branch')).related, [place('root', 'branches from')]);
});

test('records: the plaintext inbox keys texts by file name and bytes', async () => {
  const { call } = await workspace();
  const file = async (name, text) => {
    const bytes = new TextEncoder().encode(text);
    const digest = Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
    return { name, text: text.replace(/^﻿/u, ''), digest };
  };
  const files = [await file('first.txt', 'Same text'), await file('second.txt', 'Same text')];
  assert.deepEqual(await call('importInbox', files), { added: 2, duplicates: 0 });
  assert.deepEqual(await call('importInbox', [await file('first.txt', '﻿Same text'), files[1]]), { added: 1, duplicates: 1 });

  const item = (await call('listInbox')).find(entry => entry.name === 'second.txt');
  const noteId = uuid();
  await call('saveNote', noteId, 'A note from the inbox', true, item.id);
  await call('deferInbox', item.id);
  assert.equal((await call('listInbox')).at(-1).id, item.id);
  assert.deepEqual((await call('getInboxItem', item.id)).notes, [{ id: noteId, title: 'A note from the inbox' }]);
  const removed = await call('removeInbox', item.id);
  await call('restoreRecord', removed);
  assert.deepEqual((await call('getInboxItem', item.id)).notes, [{ id: noteId, title: 'A note from the inbox' }]);
  await call('removeInbox', item.id);
  assert.equal(await call('getInboxItem', item.id), null);
  assert.equal((await call('getNote', noteId)).text, 'A note from the inbox');
});

test('records: academic sources keep the shared artifact identity and round-trip BibTeX', async () => {
  const { call, get } = await workspace();
  for (const vectors of Object.values(await example('v1/identity.json'))) {
    for (const pair of vectors) {
      for (const record of pair) {
        if (record.kind === 'topic' || record.kind === 'artifact') assert.equal(artifactFor(record.name).id, record.id, record.name);
      }
    }
  }
  // The Cyrillic Tje case pair was added in Unicode 16.0.
  assert.equal(artifactFor('Ᲊ').id, artifactFor('ᲊ').id);
  assert.throws(() => artifactFor('\ud800'));

  const { citations } = await example('v2/desktop.json');
  const raw = render(citations).replace('  year = {2024},', '  year = 2024, support = {\\textsc{EU} # literal},');
  const [first, second] = await call('importSources', await call('previewBibtex', raw));
  assert.notEqual(first.id, second.id);
  assert.deepEqual(first.artifact, citations[0].artifact);
  assert.deepEqual(second.artifact, first.artifact);
  assert.equal((await call('sourceLibrary')).artifacts.length, 1);
  assert.equal(second.fields.support, '\\textsc{EU} # literal');

  const changed = { ...second, fields: { ...second.fields, edition: '3' } };
  const updated = await call('saveSource', second, changed);
  await assert.rejects(call('saveSource', second, changed), /changed/u);
  assert.deepEqual(await get(first.kind, first.id), first);
  assert.equal(updated.id, second.id);
  const noteId = uuid();
  const artifactId = first.artifact.id;
  await call('saveNote', noteId, 'A related note', true, null, artifactId);
  const annotation = await call('addAnnotation', artifactId, 'A second reading', 'p. 42');
  const links = await call('sourceLinks', artifactId);
  assert.deepEqual(links.notes, [{ id: noteId, title: 'A related note' }]);
  assert.deepEqual(links.annotations, [annotation]);
  const exported = await call('previewBibtex', await call('exportBibtex'));
  assert.deepEqual(exported[0].fields, first.fields);
  assert.deepEqual(exported[1].fields, changed.fields);

  const merged = await call('reconcileSource', first, updated, ['year'], false, false, true);
  assert.equal(merged.citationKey, first.citationKey);
  assert.equal(merged.fields.year, '2024');
  assert.equal(merged.fields.support, updated.fields.support);
  assert.equal(await get(second.kind, second.id), null);
  assert.deepEqual(await call('sourceLinks', artifactId), links);
});

test('records: a synced artifact keeps its URLs through a source import, and its thumbnail shows on notes', async () => {
  const { call, put, get } = await workspace();
  const { citations } = await example('v2/desktop.json');
  const artifact = { ...artifactFor(citations[0].fields.title), primaryUrl: 'https://example.org/curves',
    urls: { archive: 'https://web.archive.org/web/2026/https://example.org/curves' } };
  await put(artifact);
  await call('importSources', await call('previewBibtex', render(citations)));
  assert.deepEqual(await get('artifact', artifact.id), artifact);

  const [pictured, note] = await example('v5/records.json');
  await put(pictured, [Buffer.from(IMAGE, 'base64')]);
  await put(note);
  const [related] = (await call('getNote', note.id)).related;
  assert.equal(related.label, pictured.name);
  assert.equal(related.primaryUrl, pictured.primaryUrl);
  assert.deepEqual(related.thumbnail, pictured.thumbnail);
  assert.deepEqual((await call('sourceLinks', pictured.id)).thumbnail, pictured.thumbnail);
  assert.ok((await call('getImage', pictured.thumbnail.id)).startsWith('data:image/png;base64,'));
});

test('records: BibTeX macros, custom types, and a bad batch that imports nothing', async () => {
  const { call } = await workspace();
  const text = String.raw`
    % @ignore{comment}
    @string{cup = "Cambridge"}
    @custom_edition(publisher2024,
      title = "B{\'e}zier " # {Curves},
      publisher = cup # " University Press",
      file = {:/tmp/a.pdf:PDF}, month = feb, options = {})
    @misc{withoutFields}
  `;
  const [custom, empty] = await call('previewBibtex', text);
  assert.equal(custom.work.name, 'Bézier Curves');
  assert.equal(custom.bibtexType, 'custom_edition');
  assert.deepEqual(custom.fields, {
    title: String.raw`B{\'e}zier Curves`, publisher: 'Cambridge University Press',
    file: ':/tmp/a.pdf:PDF', month: 'February', options: '',
  });
  assert.equal(empty.work.name, 'withoutFields');
  await assert.rejects(call('importSources', [custom, { ...empty, citationKey: custom.citationKey }]), /already in use/u);
  assert.deepEqual(await call('sourceLibrary'), { entries: [], artifacts: [] });
  await assert.rejects(call('previewBibtex', text + '@book{broken, title = {Unclosed}'), /BibTeX line/u);
  await assert.rejects(call('importSources', [custom, { ...empty, fields: { title: 'Unclosed {' } }]), /brace grouping/u);
  assert.deepEqual(await call('sourceLibrary'), { entries: [], artifacts: [] });
});

test('records: card keys are the card schema fields', async () => {
  const schema = JSON.parse(await readFile(new URL('gestalts/card/v2.json', core), 'utf8'));
  assert.deepEqual(CARD_KEYS, new Set(['kind', 'id', ...Object.keys(schema.properties)]));
});

test('records: saved cards conform, and edits keep what the editor does not show', async () => {
  const { call, put } = await workspace();
  const card = await call('saveCard', { front: 'xin chào', back: 'hello', tags: [' Vietnamese ', '', 'Vietnamese'] });
  assert.deepEqual(check(card), []);
  assert.deepEqual(card.tags, ['Vietnamese']);
  const examples = (await Promise.all(['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7', 'v8']
    .map(version => example(`${version}/records.json`).catch(() => [])))).flat();
  for (const record of examples.filter(record => record.kind === 'card' && !record.frontImage && !record.backImage)) {
    await put(record);
    const edited = await call('saveCard', { front: (record.front ?? '') + ' (edited)', back: record.back }, record.id);
    assert.deepEqual(check(edited), []);
    for (const key of ['id', 'about', 'related']) assert.deepEqual(edited[key], record[key]);
    assert.ok(!('suspended' in edited));
  }
  await assert.rejects(call('saveCard', { front: ' ', back: 'x' }), /front and a back/u);
  await assert.rejects(call('saveCard', { front: 'x' }), /front and a back/u);
});

test('records: reviews are conforming learning events about the card; deleting a card keeps them', async () => {
  const { call } = await workspace();
  const card = await call('saveCard', { front: 'a', back: 'b' });
  for (const score of [-2, -1, 1, 2]) {
    const event = await call('reviewCard', card.id, score, AT);
    assert.deepEqual(check(event), []);
    assert.deepEqual(event.about, [{ ref: 'card:' + card.id }]);
  }
  for (const [score, at] of [[0, AT], [true, AT], [3, AT], [1, 1], ['good', AT]]) {
    await assert.rejects(call('reviewCard', card.id, score, at), /Invalid review/u);
  }
  assert.equal((await call('listCards')).events.length, 4);
  await call('deleteCard', card.id);
  assert.deepEqual((await call('listCards')).cards, []);
  assert.equal((await call('listCards')).events.length, 4);
  await assert.rejects(call('reviewCard', card.id, 1, AT), /no longer exists/u);
});
