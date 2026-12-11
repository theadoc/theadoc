import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildsOn, validatePlatforms } from '../src/targets.mjs';

test('targets: a view runs on web and desktop unless it says otherwise', () => {
  const reach = validatePlatforms({});
  assert.deepEqual(reach, { platforms: ['web', 'desktop'], requires: [] });
  assert.ok(buildsOn('web', reach) && buildsOn('desktop', reach));
});

test('targets: a desktop-only view, or one needing a local model, stays off the web', () => {
  const desktopOnly = validatePlatforms({ platforms: ['desktop'] });
  assert.ok(!buildsOn('web', desktopOnly));
  assert.ok(buildsOn('desktop', desktopOnly));
  const llm = validatePlatforms({ requires: ['localLLM'] });
  assert.ok(!buildsOn('web', llm));
  assert.ok(buildsOn('desktop', llm));
});

test('targets: dev builds every view', () => {
  assert.ok(buildsOn('dev', validatePlatforms({ platforms: ['desktop'], requires: ['fs', 'localLLM'] })));
});

test('targets: unknown platforms and capabilities are refused', () => {
  assert.throws(() => validatePlatforms({ platforms: ['mobile'] }), /platforms/);
  assert.throws(() => validatePlatforms({ platforms: [] }), /at least one/);
  assert.throws(() => validatePlatforms({ requires: ['camera'] }), /requires/);
});
