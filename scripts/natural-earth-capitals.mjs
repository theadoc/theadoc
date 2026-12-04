// Builds the stored file of the world-capitals dataset from Natural Earth
// (public domain). Download geojson/ne_110m_populated_places.geojson and
// geojson/ne_50m_admin_0_countries.geojson from
// https://github.com/nvkelso/natural-earth-vector, then run:
//
//   node scripts/natural-earth-capitals.mjs <ne_110m_populated_places.geojson> <ne_50m_admin_0_countries.geojson>
//
// Each capital carries its own Wikidata item ID and its country's, so views
// can match it against `wikidata:` signals about either.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const [placesFile, countriesFile] = process.argv.slice(2);
if (!placesFile || !countriesFile) {
  throw new Error('Usage: node scripts/natural-earth-capitals.mjs <ne_110m_populated_places.geojson> <ne_50m_admin_0_countries.geojson>');
}
const read = async path => JSON.parse(await readFile(path, 'utf8')).features.map(feature => feature);
const round = value => Math.round(value * 1000) / 1000;
const qid = value => (/^Q\d+$/u.test(value ?? '') ? value : undefined);

const countries = new Map((await read(countriesFile)).map(({ properties: p }) => [p.ADM0_A3, qid(p.WIKIDATAID)]));
const places = (await read(placesFile))
  .filter(({ properties }) => properties.ADM0CAP === 1)
  .map(({ properties: p, geometry }) => ({
    name: p.NAME, country: p.ADM0NAME, lon: round(geometry.coordinates[0]), lat: round(geometry.coordinates[1]),
    ...(qid(p.WIKIDATAID) ? { wikidata: p.WIKIDATAID } : {}),
    ...(countries.get(p.ADM0_A3) ? { countryWikidata: countries.get(p.ADM0_A3) } : {}),
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

const folder = new URL('../src/datasets/world-capitals/files/', import.meta.url);
await mkdir(folder, { recursive: true });
await writeFile(new URL('points.json', folder), JSON.stringify(places));
console.log(`Wrote ${places.length} capitals; ${places.filter(p => !p.wikidata).length} without an ID, ${places.filter(p => !p.countryWikidata).length} without a country ID.`);
