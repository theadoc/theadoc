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
