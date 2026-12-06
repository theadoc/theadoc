import assert from 'node:assert/strict';
import test from 'node:test';
import { homeRows, parseViewLog, validateHome } from './home-rows.mjs';

// Newest commit first, as `git log --format=%x00%ct --name-only` prints it.
const commits = [
  [400, 'src/views/b/preview.png', 'src/views/b/view.yml'],
  [300, 'src/views/a/activity.js'],
  [200, 'src/views/b/activity.js', 'src/views/b/view.yml'],
  [100, 'src/views/a/activity.js', 'src/views/a/view.yml', 'src/other.js'],
];
const log = commits.map(([time, ...files]) => `\x00${time}\n\n${files.join('\n')}\n`).join('');

test('git log gives each view the commit that added it and its last code change', () => {
  const dates = parseViewLog(log);
  assert.deepEqual(dates.get('a'), { added: 100_000, updated: 300_000 });
  // A preview recapture and a manifest edit are not code changes.
  assert.deepEqual(dates.get('b'), { added: 200_000 });
  assert.equal(dates.size, 2);
});

const entries = [
  { slug: 'a', title: 'A', tags: ['Mathematics'] },
  { slug: 'b', title: 'B', tags: ['mathematics', 'physics'] },
  { slug: 'c', title: 'C', tags: ['physics'] },
];
const titles = row => row.views.map(view => view.slug);

test('rows come from the config in its order', () => {
  const home = validateHome({ limit: 2, rows: [
    { kind: 'recent', title: 'Recent' },
    { kind: 'added', title: 'New' },
    { kind: 'updated', title: 'Updated' },
    { kind: 'tags', min: 2, show: 1 },
  ] });
  const rows = homeRows(home, entries, parseViewLog(log), 999_000);
  assert.deepEqual(rows.map(row => [row.title, titles(row), row.more, row.hidden]), [
    ['Recent', [], undefined, undefined],
    // c is not committed yet, so it counts as added now; the row is cut at the limit.
    ['New', ['c', 'b'], undefined, undefined],
    // a is the only view with a code change after it was added.
    ['Updated', ['a'], undefined, undefined],
    // Every tag row links to its page; past `show`, rows start hidden.
    ['Mathematics', ['a', 'b'], 'tags/mathematics/', false],
    ['Physics', ['b', 'c'], 'tags/physics/', true],
  ]);
});

test('a tag row is cut at the limit and knows its full size', () => {
  const home = validateHome({ limit: 1, rows: [{ kind: 'tags', min: 2 }] });
  assert.deepEqual(homeRows(home, entries, undefined).map(row => [row.tag, titles(row), row.size]), [
    ['mathematics', ['a'], 2],
    ['physics', ['b'], 2],
  ]);
});

test('rows may set their own limit, and views shown as new are not also shown as updated', () => {
  const home = validateHome({ rows: [
    { kind: 'recent', title: 'Recent', limit: 5 },
    { kind: 'added', title: 'New', limit: 1 },
    { kind: 'updated', title: 'Updated' },
  ] });
  const dates = new Map([['a', { added: 300, updated: 400 }], ['b', { added: 100, updated: 200 }], ['c', { added: 0 }]]);
  assert.deepEqual(homeRows(home, entries, dates).map(row => [row.title, titles(row), row.limit]), [
    ['Recent', [], 5],
    ['New', ['a'], undefined],
    ['Updated', ['b'], undefined],
  ]);
  assert.throws(() => validateHome({ rows: [{ kind: 'tags', limit: 0 }] }), /positive whole limit/);
});

test('without git history the date rows are left out', () => {
  const home = validateHome({ rows: [{ kind: 'added', title: 'New' }, { kind: 'updated', title: 'Updated' }] });
  assert.deepEqual(homeRows(home, entries, undefined), []);
});

test('the config is checked', () => {
  assert.throws(() => validateHome({ rows: [{ kind: 'popular', title: 'Hot' }] }), /Unknown row kind popular/);
  assert.throws(() => validateHome({ rows: [{ kind: 'added' }] }), /Expected a title/);
  assert.throws(() => validateHome({ rows: [{ kind: 'tags', title: 'Topics' }] }), /titles from the tags/);
  assert.throws(() => validateHome({ rows: [{ kind: 'tags', show: 0 }] }), /positive whole show/);
  assert.throws(() => validateHome({ rows: [{ kind: 'tags', min: 1 }] }), /min of at least 2/);
  assert.throws(() => validateHome({ limit: 0, rows: [] }), /positive whole limit/);
});
