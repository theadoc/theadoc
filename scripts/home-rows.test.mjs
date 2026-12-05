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
const slugs = new Set(entries.map(entry => entry.slug));
const titles = row => row.views.map(view => view.slug);

test('rows come from the config in its order', () => {
  const home = validateHome({ limit: 2, rows: [
    { kind: 'recent', title: 'Recent' },
    { kind: 'added', title: 'New' },
    { kind: 'updated', title: 'Updated' },
    { kind: 'views', title: 'Path', views: ['c', 'a'] },
    { kind: 'tags', tags: ['mathematics', 'physics', 'history'] },
  ] }, slugs);
  const rows = homeRows(home, entries, parseViewLog(log), 999_000);
  assert.deepEqual(rows.map(row => [row.title, titles(row), row.more]), [
    ['Recent', [], undefined],
    // c is not committed yet, so it counts as added now; the row is cut at the limit.
    ['New', ['c', 'b'], undefined],
    // a is the only view with a code change after it was added.
    ['Updated', ['a'], undefined],
    ['Path', ['c', 'a'], undefined],
    ['Mathematics', ['a', 'b'], undefined],
    ['Physics', ['b', 'c'], undefined],
  ]);
});

test('a cut-off tag row links to the rest', () => {
  const home = validateHome({ limit: 1, rows: [{ kind: 'tags', tags: ['physics'] }] }, slugs);
  assert.deepEqual(homeRows(home, entries, undefined), [
    { kind: 'tag', title: 'Physics', views: [entries[1]], more: 'learn/?tag=physics' },
  ]);
});

test('rows may set their own limit, and views shown as new are not also shown as updated', () => {
  const home = validateHome({ rows: [
    { kind: 'recent', title: 'Recent', limit: 5 },
    { kind: 'added', title: 'New', limit: 1 },
    { kind: 'updated', title: 'Updated' },
  ] }, slugs);
  const dates = new Map([['a', { added: 300, updated: 400 }], ['b', { added: 100, updated: 200 }], ['c', { added: 0 }]]);
  assert.deepEqual(homeRows(home, entries, dates).map(row => [row.title, titles(row), row.limit]), [
    ['Recent', [], 5],
    ['New', ['a'], undefined],
    ['Updated', ['b'], undefined],
  ]);
  assert.throws(() => validateHome({ rows: [{ kind: 'tags', tags: ['x'], limit: 0 }] }, slugs), /positive whole limit/);
});

test('without git history the date rows are left out', () => {
  const home = validateHome({ rows: [{ kind: 'added', title: 'New' }, { kind: 'updated', title: 'Updated' }] }, slugs);
  assert.deepEqual(homeRows(home, entries, undefined), []);
});

test('the config is checked against the catalog', () => {
  assert.throws(() => validateHome({ rows: [{ kind: 'views', title: 'Path', views: ['missing'] }] }, slugs), /Unknown view missing/);
  assert.throws(() => validateHome({ rows: [{ kind: 'popular', title: 'Hot' }] }, slugs), /Unknown row kind popular/);
  assert.throws(() => validateHome({ rows: [{ kind: 'added' }] }, slugs), /Expected a title/);
  assert.throws(() => validateHome({ limit: 0, rows: [] }, slugs), /positive whole limit/);
});
