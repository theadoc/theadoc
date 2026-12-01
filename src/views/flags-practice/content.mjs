import { nameId } from '../../name-id.mjs';
import { factKey } from './scheduler.mjs';

export default async function flagsEntry(app, { datasets }) {
  const dataset = datasets.flags[0];
  const flags = await dataset.json('flags.json');
  const codes = new Set(flags.map(flag => flag.code));
  const paths = new Set(await dataset.paths());
  if (codes.size !== flags.length || codes.size < 2) throw Error('Expected distinct flags to practice');
  const facts = flags.map(({ code, name, path, lookalikes, distractors }) => {
    if (!/^[A-Z]{2}$/.test(code) || !name || !paths.has(path)
      || [...lookalikes, ...distractors].some(other => other === code || !codes.has(other))) {
      throw Error('Invalid flag data for ' + code);
    }
    return { kind: 'fact', id: 'key:' + app + ':' + factKey(code), statement: 'Flag of ' + name };
  });
  const topic = { kind: 'topic', id: nameId('Country flags'), name: 'Country flags' };
  const ref = ({ kind, id }) => ({ kind, id });
  const targets = facts.map(fact => ({ target: ref(fact) }));
  return {
    records: [topic, ...facts],
    topics: [{ target: ref(topic) }],
    exercises: [{ id: 'identify-flag', title: 'Identify the flag', practices: targets, assesses: targets }],
    topicLinks: [{ subject: ref(topic), relation: 'within', object: { kind: 'topic', id: nameId('Geography') } }],
  };
}
