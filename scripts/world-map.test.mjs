import assert from 'node:assert/strict';
import test from 'node:test';
import { geoContains, geoOrthographic } from 'd3';
import { countryVisibility, fitCamera } from '../src/views/world-map/projection.ts';

const island = (lon, lat, size) => ({
  type: 'Polygon',
  coordinates: [[[lon, lat], [lon, lat + size], [lon + size, lat + size], [lon + size, lat], [lon, lat]]],
});
const projection = () => geoOrthographic().clipAngle(90).scale(200).translate([200, 200])
  .clipExtent([[0, 0], [400, 400]]);

test('widely spaced islands get a marker on land', () => {
  const view = projection();
  const islands = [island(-20, 0, 0.1), island(20, 0, 0.2)];
  const { marker } = countryVisibility(view, islands);
  assert.ok(marker);
  assert.ok(geoContains(islands[1], view.invert(marker)));
  assert.equal(countryVisibility(view.rotate([180, 0]), islands).visible, false);
});

test('a substantial visible island needs no marker', () => {
  assert.deepEqual(countryVisibility(projection(), [island(0, 0, 10)]),
    { visible: true, marker: undefined });
});

test('islands across the antimeridian fit together', () => {
  const islands = [island(179, 0, 0.25), island(-179, 0, 0.25)];
  const camera = fitCamera(islands, 400, 400);
  assert.ok(Math.abs(camera.center[0]) > 178);
  assert.ok(camera.k > 10);
});

test('a daily asks the same countries for everyone, all to find on the map', async () => {
  const { readFile } = await import('node:fs/promises');
  const { dailyRound, DAILY_SIZE } = await import('../src/views/world-map/scheduler.mjs');
  const { seeded } = await import('theadoc/daily');
  const content = JSON.parse(await readFile(new URL('../src/datasets/world-countries/files/countries.json', import.meta.url), 'utf8'));
  const key = 'world-map/world-countries/2026-12-08';
  const round = dailyRound(content, seeded(key));
  assert.deepEqual(dailyRound(content, seeded(key)), round);
  assert.equal(round.length, DAILY_SIZE);
  assert.equal(new Set(round.map(exercise => exercise.country)).size, DAILY_SIZE);
  for (const exercise of round) {
    assert.equal(exercise.type, 'find-on-world-map');
    assert.ok(content[/** @type {string} */ (exercise.country)].worldMap?.enabled);
  }
  assert.notDeepEqual(dailyRound(content, seeded('world-map/world-countries/2026-12-09')), round);
});
