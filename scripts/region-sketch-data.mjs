// Rebuild the demo outlines with the Natural Earth v5.1.2 admin-1 GeoJSON:
// node scripts/region-sketch-data.mjs /path/to/ne_10m_admin_1_states_provinces.geojson
import { readFile, writeFile } from 'node:fs/promises';
import { geoArea } from 'd3';
import mapshaper from 'mapshaper';

const input = process.argv[2];
if (!input) throw new Error('Provide the Natural Earth 1:10m admin-1 GeoJSON file.');
const { features } = JSON.parse(await readFile(input, 'utf8'));
const naturalEarth = 'https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-1-states-provinces/';

const states = [
  ['rajasthan', 'Rajasthan', 'The large northwestern state along the border with Pakistan.', 'IN-RJ'],
  ['gujarat', 'Gujarat', 'The western state whose coastline wraps around the Gulfs of Kutch and Khambhat.', 'IN-GJ'],
  ['maharashtra', 'Maharashtra', 'On the Arabian Sea south of Gujarat, extending far inland.', 'IN-MH'],
  ['madhya-pradesh', 'Madhya Pradesh', 'An inland state east of Gujarat and north of Maharashtra.', 'IN-MP'],
  ['odisha', 'Odisha', 'On the east coast along the Bay of Bengal.', 'IN-OR'],
  ['karnataka', 'Karnataka', 'South of Maharashtra, with a short Arabian Sea coast and a broad inland area.', 'IN-KA'],
  ['kerala', 'Kerala', 'The narrow strip along the southwestern coast.', 'IN-KL'],
  ['tamil-nadu', 'Tamil Nadu', 'At the southeastern tip of mainland India, across the water from Sri Lanka.', 'IN-TN'],
].map(([id, name, note, code]) => ({
  id, name, note, source: naturalEarth, select: p => p.adm0_a3 === 'IND' && p.iso_3166_2 === code,
}));

const languages = [
  {
    id: 'welsh', name: 'Welsh', note: 'Wales, on the western side of Great Britain.',
    source: 'https://www.gov.wales/welsh-language-wales-census-2021',
    select: p => p.adm0_a3 === 'GBR' && p.geonunit === 'Wales',
  },
  {
    id: 'galician', name: 'Galician', note: 'Galicia, in northwestern Spain immediately north of Portugal.',
    source: 'https://mptmd.gob.es/en/portal/politica-territorial/autonomica/lenguas-cooficiales/normativa-y-jurisprudencia/normativa_autonomica/gallego',
    select: p => p.adm0_a3 === 'ESP' && p.region === 'Galicia',
  },
  {
    id: 'breton', name: 'Breton', note: 'Western Brittany, on the peninsula in northwestern France.',
    source: 'https://www.bretagne.bzh/app/uploads/rapport_gallo_octobre2015.pdf#page=18',
    select: p => p.adm0_a3 === 'FRA' && p.region === 'Bretagne',
  },
  {
    id: 'west-frisian', name: 'West Frisian', note: 'Fryslân, a province along the northern coast of the Netherlands.',
    source: 'https://www.rijksoverheid.nl/themas/overheid-en-democratie/erkende-talen/de-friese-taal',
    select: p => p.iso_3166_2 === 'NL-FR',
  },
  {
    id: 'corsican', name: 'Corsican', note: 'Corsica, the French island north of Sardinia.',
    source: 'https://www.isula.corsica/linguacorsa/Approche-statutaire-et-sociolinguistique-de-la-langue-corse_a79.html',
    select: p => p.adm0_a3 === 'FRA' && p.region === 'Corse',
  },
  {
    id: 'sardinian', name: 'Sardinian', note: 'Sardinia, the large Italian island south of Corsica. Several other languages are also spoken on the island.',
    source: 'https://lingualia.bnm-consulting.eu/en/langue/sarde',
    select: p => p.adm0_a3 === 'ITA' && p.region === 'Sardegna',
  },
];

const collection = features => ({ type: 'FeatureCollection', features });

function mainRing(geometry) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const outerRings = polygons.map(([ring]) => {
    const area = geoArea({ type: 'Polygon', coordinates: [ring] });
    return area <= 2 * Math.PI ? { ring, area } : { ring: ring.toReversed(), area: 4 * Math.PI - area };
  });
  return outerRings.sort((a, b) => b.area - a.area)[0].ring;
}

async function makeOutline(region, interval) {
  const selected = features.filter(feature => region.select(feature.properties));
  if (!selected.length) throw new Error(`Natural Earth has no records for ${region.name}.`);
  const files = { 'region.geojson': JSON.stringify(collection(selected)) };
  let commands = '-i region.geojson -dissolve';
  if (region.id === 'breton') {
    // Use the area west of the traditional line from Plouha to the Rhuys
    // peninsula, extended outside Brittany at each end.
    files['western.geojson'] = JSON.stringify({
      type: 'Polygon', coordinates: [[[-7, 46], [-2.54, 46], [-2.77, 47.52], [-2.93, 48.68], [-3.1, 50], [-7, 50], [-7, 46]]],
    });
    commands += ' -clip western.geojson';
  }
  commands += ` -simplify dp interval=${interval}m keep-shapes -o outline.geojson geojson-type=FeatureCollection precision=0.0001`;
  const result = await mapshaper.applyCommands(commands, files);
  const output = JSON.parse(result['outline.geojson'].toString('utf8'));
  return mainRing(output.features[0].geometry);
}

async function writeTopic(id, frame, languageAreas, regions, interval) {
  const rows = await Promise.all(regions.map(async region => {
    const { id, name, note, source } = region;
    const ring = await makeOutline(region, interval);
    return { id, name, note, source, ring };
  }));
  const items = rows.map(row => '    ' + JSON.stringify(row)).join(',\n');
  const content = `{\n  "frame": ${JSON.stringify(frame)},\n  "languageAreas": ${languageAreas},\n  "regions": [\n${items}\n  ]\n}\n`;
  await writeFile(new URL(`../src/datasets/${id}/files/regions.json`, import.meta.url), content);
}

await writeTopic('india-regions', [[66, 6], [98, 36]], false, states, 3300);
await writeTopic('europe-regional-languages', [[-13, 35], [36, 68]], true, languages, 1300);
