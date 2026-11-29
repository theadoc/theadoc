// Validates the curriculum, core lines, word origins and facts against the atlas regions
// and publishes them as lesson.json.
import { readFile } from 'node:fs/promises';
import { parse } from 'yaml';
import { buildLesson } from '../../views/brain-atlas/lesson.mjs';

const read = async (dataset, name) => parse(await readFile(new URL(`${dataset.id}/${name}`, dataset.root), 'utf8'));

export default async function deriveBrainLesson({ dataset, files }) {
  const atlasFiles = await files(dataset.meta.atlas);
  const atlas = JSON.parse(new TextDecoder().decode(atlasFiles.get('regions.json')));
  const lesson = buildLesson({
    curriculum: await read(dataset, 'curriculum.yml'),
    glosses: await read(dataset, 'glosses.yml'),
    facts: await read(dataset, 'facts.yml'),
    core: await read(dataset, 'core.yml'),
    regions: atlas.regions,
  });
  return new Map([['lesson.json', new TextEncoder().encode(JSON.stringify(lesson))]]);
}
