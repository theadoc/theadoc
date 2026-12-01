import { nameId } from '../../name-id.mjs';

// One exercise per target language. Its words are bulk facts, one per flemma
// (a lemma with the part of speech ignored): recognizing the word when reading.
// Keys are permanent and shared by any view that practises reading these words.
export default async function tatoebaReadingEntry(app, { datasets }) {
  const records = [];
  const topics = [];
  const exercises = [];
  const topicLinks = [];
  const link = ({ kind, id }) => ({ target: { kind, id } });

  for (const dataset of datasets.target) {
    const { language, name, factPrefix, skill: skillKey } = dataset.meta;
    if (factPrefix !== `key:${app}:word/${language}/`) throw new Error(`Unexpected fact prefix in ${dataset.id}`);
    const flemmas = await dataset.json('flemmas.json');
    const topic = { kind: 'topic', id: nameId(`${name} reading`), name: `${name} reading` };
    const skill = { kind: 'skill', id: `key:${app}:${skillKey}`, name: `Understand written ${name} sentences` };
    records.push(topic, skill);
    topics.push(link(topic));
    topicLinks.push({ subject: link(topic).target, relation: 'within', object: { kind: 'topic', id: nameId(name) } });
    exercises.push({
      id: `reading-${language}`, title: `Read ${name} sentences`, dataset: { slot: 'target', id: dataset.id },
      tags: [name, 'reading'],
      topics: [link(topic)], practices: [link(skill)], assesses: [link(skill)],
      bulk: {
        prefix: factPrefix,
        records: flemmas.map(([flemma]) => ({
          kind: 'fact', id: `${factPrefix}${flemma}/recognize`, statement: `Recognize the ${name} word “${flemma.replaceAll('_', ' ')}” when reading`,
        })),
      },
    });
  }
  return { records, topics, exercises, topicLinks };
}
