import { nameId } from '../../name-id.mjs';
import { factKey } from './scheduler.mjs';
import { nameOf } from './questions.mjs';

// The works each region's geometry rests on, by the model's source field.
const SOURCES = {
  'Z-Anatomy / BodyParts3D': { name: 'Z-Anatomy (based on BodyParts3D, DBCLS)', primaryUrl: 'https://github.com/itayinbarr/brainproject#attribution--licence' },
  'CIT168 (Pauli 2018)': { name: 'CIT168 subcortical atlas (Pauli, Nili & Tyszka 2018)', primaryUrl: 'https://osf.io/jkzwp/' },
  'CIT168 amygdala (Tyszka 2016)': { name: 'CIT168 amygdala atlas (Tyszka & Pauli 2016)', primaryUrl: 'https://osf.io/hksa6/' },
  'Najdenovska 2018': { name: 'Thalamic nuclei atlas (Najdenovska et al. 2018)', primaryUrl: 'https://doi.org/10.5281/zenodo.1405484' },
  'Neudorfer 2020': { name: 'Hypothalamic region atlas (Neudorfer et al. 2020)', primaryUrl: 'https://doi.org/10.5281/zenodo.3942115' },
  'HCP1065 (Yeh 2022, CC BY-SA 4.0)': { name: 'HCP1065 tractography atlas (Yeh 2022)', primaryUrl: 'https://github.com/frankyeh/data-atlas' },
};
const MODEL = { name: 'Brain Project 3D brain model', primaryUrl: 'https://github.com/itayinbarr/brainproject' };

// One fact per region (where it is and what it looks like). Exercises follow the
// curriculum groups, so the learning pages show the same order as the view.
export default async function brainAtlasEntry(app, { datasets }) {
  const records = new Map();
  const add = record => records.set(`${record.kind}:${record.id}`, record);
  // Neuroanatomy is an authored topic (src/topics/neuroanatomy).
  const topic = { id: nameId('Neuroanatomy') };
  const artifact = source => {
    const record = { kind: 'artifact', id: nameId(source.name), ...source };
    add(record);
    return { kind: 'artifact', id: record.id };
  };
  const model = artifact(MODEL);
  const [atlasSet] = datasets.atlas;
  const [lessonSet] = datasets.lesson;
  const atlas = await atlasSet.json('regions.json');
  const lesson = await lessonSet.json('lesson.json');
  const regions = new Map(atlas.regions.map(region => [region.id, region]));
  for (const region of atlas.regions) {
    const basedOn = [model, ...region.sources.map(source => {
      if (!SOURCES[source]) throw new Error(`No artifact for source ${source}`);
      return artifact(SOURCES[source]);
    })];
    const name = nameOf(region.label);
    add({ kind: 'fact', id: `key:${app}:${factKey(region.id)}`, statement: `Location and shape of ${name} in the brain`, basedOn: [...new Map(basedOn.map(b => [b.id, b])).values()] });
  }
  const exercises = lesson.groups.map(group => {
    const targets = group.regions.filter(id => regions.has(id)).map(id => ({ target: { kind: 'fact', id: `key:${app}:${factKey(id)}` } }));
    return {
      id: `brain-${group.id}`, title: `Brain regions: ${group.title.toLowerCase()}`,
      topics: [{ target: { kind: 'topic', id: topic.id } }], practices: targets, assesses: targets,
      dataset: { slot: 'lesson', id: lessonSet.id },
    };
  });
  return { records: [...records.values()], topics: [{ target: { kind: 'topic', id: topic.id } }], exercises, topicLinks: [] };
}
