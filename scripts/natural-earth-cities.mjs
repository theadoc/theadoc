// Builds the stored file of the world-cities dataset from Natural Earth
// populated places at 1:50m (public domain). Download
// geojson/ne_50m_populated_places.geojson from
// https://github.com/nvkelso/natural-earth-vector, then run:
//
//   node scripts/natural-earth-cities.mjs <ne_50m_populated_places.geojson>
//
// Scientific stations are left out. `rank` is the 1-based rank by POP_MAX.
// `wikidata` is the place's Wikidata item ID, where Natural Earth has one.
// `label` is the name, plus the country (or the region, within one country)
// where several places share a name.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const [source] = process.argv.slice(2);
if (!source) throw new Error('Usage: node scripts/natural-earth-cities.mjs <ne_50m_populated_places.geojson>');

const SKIP_CLASSES = new Set(['Scientific station', 'Historic place']);

const round = (/** @type {number} */ value) => Math.round(value * 1000) / 1000;
const clean = (/** @type {string} */ text) => text.replace(/\s+/gu, ' ').trim();

const { features } = JSON.parse(await readFile(source, 'utf8'));
const places = features
  .filter((/** @type {any} */ { properties }) => !SKIP_CLASSES.has(properties.FEATURECLA))
  .map((/** @type {any} */ { properties: p }) => {
    let name = clean(p.NAME);
    // The source lists a second "Niamey" in the Maradi region: that is Maradi.
    if (name === 'Niamey' && p.ADM1NAME === 'Maradi') name = 'Maradi';
    return {
      id: String(p.NE_ID), name, country: clean(p.ADM0NAME), region: p.ADM1NAME ? clean(p.ADM1NAME) : '',
      lon: round(p.LONGITUDE), lat: round(p.LATITUDE), pop: p.POP_MAX, capital: p.ADM0CAP === 1,
      ...(/^Q\d+$/u.test(p.WIKIDATAID ?? '') ? { wikidata: p.WIKIDATAID } : {}),
    };
  })
  .sort((a, b) => b.pop - a.pop || a.name.localeCompare(b.name));

/** @type {Map<string, typeof places>} */
const byName = new Map();
for (const place of places) byName.set(place.name, [...(byName.get(place.name) ?? []), place]);

/** Shorter country names for qualifiers. */
const SHORT = new Map([['United States of America', 'USA'], ['Congo (Brazzaville)', 'Republic of the Congo']]);
/** A city at least this many times larger than its namesakes keeps the bare name. */
const DOMINANT = 5;

const cities = places.map((place, i) => {
  const twins = /** @type {typeof places} */ (byName.get(place.name)); // Sorted by population, largest first.
  const sameCountry = twins.filter(twin => twin.country === place.country).length > 1;
  const bare = twins.length === 1 || (place === twins[0] && place.pop >= DOMINANT * twins[1].pop);
  const label = bare ? place.name
    : `${place.name} (${sameCountry && place.region ? place.region : SHORT.get(place.country) ?? place.country})`;
  const { region, ...rest } = place;
  return { ...rest, label, rank: i + 1 };
});

const labels = new Set(cities.map(city => city.label));
if (labels.size !== cities.length) throw new Error('Labels are not unique');

const folder = new URL('../src/datasets/world-cities/files/', import.meta.url);
await mkdir(folder, { recursive: true });
const bytes = JSON.stringify(cities);
await writeFile(new URL('cities.json', folder), bytes);
console.log(`Wrote ${cities.length} cities, ${(bytes.length / 1e3).toFixed(0)} kB.`);
console.log(cities.slice(0, 10).map(city => city.label).join(', '));
console.log(cities.filter(city => city.label !== city.name).map(city => city.label).join(', '));
