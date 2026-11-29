import { nameId } from '../../name-id.mjs';
import { identityKey, whenKey } from './scheduler.mjs';

const titles = {
  identify: 'Identify a highlighted shape',
  locate: 'Find a region or place on the map',
  place: 'Place an event or city on the map',
  when: 'Date a map or event on the timeline',
};

const year = at => at < 0 ? `${-at} BC` : `${at}`;
const identityStatement = entity => entity.shape === 'polygon' ? `Territory of the ${entity.label} on the map`
  : entity.shape === 'line' ? `Route of the ${entity.label} on the map` : `Location of ${entity.label} on the map`;
const whenStatement = (entity, at) => entity.shape === 'polygon' ? `Extent of the ${entity.label} around ${year(at)}`
  : `Date of the ${entity.label}: ${year(at)}`;

// One fact per practisable entity (where it is) and per dated keyframe (when it
// looked like this). Facts rest on the artifacts the lesson cites.
export default async function historyMapEntry(app, { datasets }) {
  const history = { kind: 'topic', id: nameId('History'), name: 'History' };
  const records = new Map();
  const topics = [];
  const topicLinks = [];
  const exercises = [];
  const add = record => records.set(`${record.kind}:${record.id}`, record);
  for (const dataset of datasets.lesson) {
    const lesson = await dataset.json('lesson.json');
    const topic = { kind: 'topic', id: nameId(lesson.topic), name: lesson.topic };
    add(topic);
    topics.push({ target: { kind: 'topic', id: topic.id } });
    topicLinks.push({ subject: { kind: 'topic', id: topic.id }, relation: 'within', object: { kind: 'topic', id: history.id } });
    const artifacts = Object.fromEntries(Object.entries(lesson.sources).map(([key, source]) => {
      const artifact = { kind: 'artifact', id: nameId(source.name), ...source };
      add(artifact);
      return [key, { kind: 'artifact', id: artifact.id }];
    }));
    const byType = { identify: [], locate: [], place: [], when: [] };
    for (const [entityId, entity] of Object.entries(lesson.entities)) {
      const basedOn = entity.sources.map(key => artifacts[key]);
      const practice = entity.practice ?? {};
      if (practice.identify || practice.locate || practice.place) {
        const fact = { kind: 'fact', id: `key:${app}:${identityKey(dataset.id, entityId)}`, statement: identityStatement(entity), basedOn };
        add(fact);
        for (const type of ['identify', 'locate', 'place']) if (practice[type]) byType[type].push(fact.id);
      }
      for (const at of practice.when?.years ?? []) {
        const fact = { kind: 'fact', id: `key:${app}:${whenKey(dataset.id, entityId, at)}`, statement: whenStatement(entity, at), basedOn };
        add(fact);
        byType.when.push(fact.id);
      }
    }
    for (const [type, ids] of Object.entries(byType)) {
      if (!ids.length) continue;
      const targets = ids.map(id => ({ target: { kind: 'fact', id } }));
      exercises.push({
        id: `${dataset.id}-${type}`, title: `${lesson.title}: ${titles[type].toLowerCase()}`,
        topics: [{ target: { kind: 'topic', id: topic.id } }], practices: targets, assesses: targets,
        dataset: { slot: 'lesson', id: dataset.id },
      });
    }
  }
  return { records: [...records.values()], topics, exercises, topicLinks };
}
