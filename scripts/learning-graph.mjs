import { nameId as deriveNameId } from '../src/name-id.mjs';

const knowledgeKinds = ['fact', 'skill'];
const relations = {
  topics: ['topic'],
  teaches: knowledgeKinds,
  answers: ['question'],
  practices: knowledgeKinds,
  assesses: knowledgeKinds,
  prerequisites: ['view', 'topic', ...knowledgeKinds],
};
export const topicRelations = ['within', 'related'];
const url = (value) => typeof value === 'string' && /^https?:\/\/\S+$/.test(value);
const plainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
// Fields beyond kind, id and label that vizint declares, per the pinned artifact v2 and fact v2.
const optionalFields = {
  artifact: {
    primaryUrl: url,
    urls: (value) => plainObject(value) && Object.entries(value).every(([label, link]) => label && url(link)),
  },
  fact: {
    basedOn: (value) => Array.isArray(value) && value.length > 0
      && new Set(value.map((reference) => plainObject(reference) && identity(reference))).size === value.length
      && value.every((reference) => plainObject(reference) && Object.keys(reference).length === 2
        && ['claim', 'artifact', 'note'].includes(reference.kind) && typeof reference.id === 'string'),
  },
};
const routeSegment = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const identity = ({ kind, id }) => `${kind}:${id}`;
export const recordLabel = (record) => record.name ?? record.statement ?? record.text;
export const exerciseAnchor = (exercise) => `exercise-${exercise.id}`;
export const compareWeights = (a, b) => (b.weight ?? -1) - (a.weight ?? -1);

export function buildLearningGraph(entries, common, topics = []) {
  const { nameId, learningTargetId, uuid } = common.$defs;
  const topicId = new RegExp(nameId.pattern);
  const uuidId = new RegExp(uuid.pattern);
  const targetIds = learningTargetId.oneOf.map((schema) => new RegExp(schema.pattern ?? uuid.pattern));
  const idsByKind = { topic: [topicId], artifact: [topicId], fact: targetIds, skill: targetIds, question: [uuidId] };
  const labelFields = { topic: 'name', artifact: 'name', fact: 'statement', skill: 'name', question: 'text' };
  const views = new Map();
  const records = new Map();
  const scopes = [];
  const slugs = new Set();

  for (const entry of entries) {
    if (typeof entry.activity !== 'string' || !entry.activity.trim() || views.has(entry.activity)) {
      throw new Error(`Invalid or duplicate activity ID: ${entry.activity}`);
    }
    if (typeof entry.slug !== 'string' || !routeSegment.test(entry.slug)
        || slugs.has(entry.slug) || entry.slug === 'learn') {
      throw new Error(`Invalid or duplicate activity route: ${entry.slug}`);
    }
    views.set(entry.activity, entry);
    slugs.add(entry.slug);

    const learning = entry.learning ?? {};
    const exercises = learning.exercises ?? [];
    scopes.push({ entry, learning });
    const exerciseIds = new Set();
    for (const exercise of exercises) {
      if (typeof exercise.id !== 'string' || !routeSegment.test(exercise.id) || exerciseIds.has(exercise.id)
          || typeof exercise.title !== 'string' || !exercise.title.trim()) {
        throw new Error(`Invalid or duplicate exercise: ${entry.activity}/${exercise.id}`);
      }
      exerciseIds.add(exercise.id);
      scopes.push({ entry, exercise, learning: exercise });
    }
  }

  const declarations = [
    ...scopes.flatMap(({ entry, learning }) => (learning.records ?? []).map((record) => [record, entry.activity])),
    ...topics.map(({ slug, record }) => [record, `topic folder ${slug}`]),
  ];
  const checkRecord = (record, location) => {
    const { kind, id } = record;
    const label = record[labelFields[kind]];
    const validId = typeof id === 'string' && Object.hasOwn(idsByKind, kind)
      && idsByKind[kind].some((pattern) => pattern.test(id))
      && (!id.startsWith('key:') || (id.isWellFormed() && id.normalize('NFC') === id));
    const extras = Object.keys(record).filter((field) => !['kind', 'id', labelFields[kind]].includes(field));
    if (!validId || typeof label !== 'string' || !label.trim()
        || !extras.every((field) => optionalFields[kind]?.[field]?.(record[field]))) {
      throw new Error(`Invalid Gestalt record ${identity(record)} in ${location}`);
    }
    if ((kind === 'topic' || kind === 'artifact') && deriveNameId(label) !== id) {
      throw new Error(`${kind === 'topic' ? 'Topic' : 'Artifact'} ${identity(record)} does not match its name in ${location}`);
    }
  };
  for (const [record, location] of declarations) {
    checkRecord(record, location);
    const key = identity(record);
    if (records.has(key)) throw new Error(`Duplicate Gestalt record: ${key}`);
    records.set(key, record);
  }
  for (const record of records.values()) {
    for (const reference of record.basedOn ?? []) {
      if (!records.has(identity(reference))) {
        throw new Error(`Unresolved basedOn reference ${identity(reference)} in ${identity(record)}`);
      }
    }
  }

  // Bulk targets: many facts or skills an exercise declares at once, such as one
  // per word of a language. Events may name them, but they stay out of the
  // graph, its pages and search, and the page loads none of them inline.
  const bulkByActivity = new Map();
  const bulkIds = new Set();
  for (const { entry, exercise } of scopes) {
    if (exercise?.bulk === undefined) continue;
    const location = `${entry.activity}/${exercise.id}`;
    const { prefix, records: list, ...rest } = exercise.bulk;
    if (Object.keys(rest).length || typeof prefix !== 'string' || !/^key:[^:]+:.+\/$/.test(prefix)
        || !Array.isArray(list) || list.length === 0) {
      throw new Error(`Invalid bulk targets in ${location}`);
    }
    const sets = bulkByActivity.get(entry.activity) ?? [];
    if (sets.some((set) => set.prefix.startsWith(prefix) || prefix.startsWith(set.prefix))) {
      throw new Error(`Overlapping bulk prefix ${prefix} in ${location}`);
    }
    for (const record of list) {
      if (!['fact', 'skill'].includes(record?.kind) || !record.id?.startsWith?.(prefix)) {
        throw new Error(`Bulk target ${record?.id} is outside ${prefix} in ${location}`);
      }
      checkRecord(record, location);
      if (bulkIds.has(identity(record)) || records.has(identity(record))) {
        throw new Error(`Duplicate Gestalt record: ${identity(record)}`);
      }
      bulkIds.add(identity(record));
    }
    const sorted = [...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    bulkByActivity.set(entry.activity, [...sets, { exercise: exercise.id, prefix, records: sorted }]);
  }

  const topicFolders = new Map(topics.map((folder) => [identity(folder.record), folder]));
  const topicLinks = [];
  const linkKeys = new Set();
  const assertions = [
    ...scopes.flatMap(({ entry, exercise, learning }) => (learning.topicLinks ?? [])
      .map((link) => [link, `view:${entry.activity}`, exercise])),
    ...topics.flatMap(({ slug, links }) => links.map((link) => [link, `topic-folder:${slug}`])),
  ];
  for (const [{ subject, relation, object }, source, exercise] of assertions) {
    const subjectKey = subject && identity(subject);
    const objectKey = object && identity(object);
    if (exercise || subject?.kind !== 'topic' || object?.kind !== 'topic' || !topicRelations.includes(relation)) {
      throw new Error(`Invalid topic link from ${source}`);
    }
    for (const key of [subjectKey, objectKey]) {
      if (!records.has(key)) throw new Error(`Unresolved topic link target ${key} from ${source}`);
    }
    if (subjectKey === objectKey) throw new Error(`Self-referential topic link ${subjectKey} from ${source}`);
    const [first, second] = relation === 'related' ? [subjectKey, objectKey].sort() : [subjectKey, objectKey];
    const linkKey = `${first} ${relation} ${second}`;
    if (linkKeys.has(linkKey)) throw new Error(`Duplicate topic link ${linkKey} from ${source}`);
    linkKeys.add(linkKey);
    topicLinks.push({ subject: records.get(subjectKey), relation, object: records.get(objectKey), source });
  }

  const linked = (key, relation, from, to) => topicLinks
    .filter((link) => link.relation === relation && identity(link[from]) === key).map((link) => link[to]);
  const topicGraph = {
    broader: (key) => linked(key, 'within', 'subject', 'object'),
    narrower: (key) => linked(key, 'within', 'object', 'subject'),
    related: (key) => [...linked(key, 'related', 'subject', 'object'), ...linked(key, 'related', 'object', 'subject')],
    // Narrower topics reachable through `within`, nearest first. Cycles are tolerated.
    descendants(key, maxDepth = 4) {
      const found = [];
      const seen = new Set([key]);
      let frontier = [{ key, via: [] }];
      for (let depth = 1; depth <= maxDepth && frontier.length; depth++) {
        frontier = frontier.flatMap(({ key: parent, via }) => topicGraph.narrower(parent).flatMap((topic) => {
          const child = identity(topic);
          if (seen.has(child)) return [];
          seen.add(child);
          const step = { topic, depth, via };
          found.push(step);
          return [{ key: child, via: [...via, topic] }];
        }));
      }
      return found;
    },
  };

  const byActivity = new Map(entries.map(({ activity }) => [activity, []]));
  const backlinks = new Map();
  for (const { entry, exercise, learning } of scopes) {
    const location = exercise ? `${entry.activity}/${exercise.id}` : entry.activity;
    for (const [relation, kinds] of Object.entries(relations)) {
      const seen = new Set();
      for (const { target, weight, reason } of learning[relation] ?? []) {
        if (!target || !kinds.includes(target.kind) || typeof target.id !== 'string'
            || (!exercise && (relation === 'practices' || relation === 'assesses'))) {
          throw new Error(`Invalid ${relation} target in ${location}`);
        }
        const key = identity(target);
        const resolved = target.kind === 'view' ? views.get(target.id) : records.get(key);
        if (!resolved) throw new Error(`Unresolved ${relation} target ${key} in ${location}`);
        if (seen.has(key)) throw new Error(`Duplicate ${relation} target ${key} in ${location}`);
        if (weight !== undefined && (!Number.isFinite(weight) || weight < 0 || weight > 1)) {
          throw new Error(`Invalid ${relation} weight for ${key} in ${location}`);
        }
        if (reason !== undefined && (relation !== 'prerequisites'
            || typeof reason !== 'string' || !reason.trim())) {
          throw new Error(`Invalid ${relation} reason for ${key} in ${location}`);
        }

        seen.add(key);
        const link = { entry, exercise, relation, target, resolved, weight, reason };
        byActivity.get(entry.activity).push(link);
        if (!backlinks.has(key)) backlinks.set(key, []);
        backlinks.get(key).push(link);
      }
    }
  }

  // What each view may report in its learning events, and what it reports
  // when it names no targets.
  const eventEntries = entries.map(({ slug, activity, type, datasets = {}, learning = {} }) => {
    const exercises = learning.exercises ?? [];
    const allowed = new Map();
    for (const scope of [learning, ...exercises]) {
      for (const record of scope.records ?? []) allowed.set(identity(record), records.get(identity(record)));
      for (const relation of ['topics', 'teaches', 'answers', 'practices', 'assesses']) {
        for (const { target } of scope[relation] ?? []) allowed.set(identity(target), records.get(identity(target)));
      }
    }
    if (type === 'attempt' && !exercises.some(exercise => exercise.assesses?.length)) {
      throw new Error(`Attempt ${activity} must define an assessed exercise`);
    }
    const [only] = exercises;
    const links = type === 'engagement' ? learning.topics ?? []
      : exercises.length === 1 ? [...only.assesses, ...(only.topics?.length ? only.topics : learning.topics ?? [])] : [];
    const targets = [...allowed.values()];
    if (targets.length === 0) throw new Error(`Missing learning event targets for ${activity}`);
    return {
      slug, activity, type, targets, defaults: [...new Set(links.map(({ target }) => target.id))],
      bulk: bulkByActivity.get(activity) ?? [],
      defaultSlots: Object.fromEntries(Object.entries(datasets).map(([name, slot]) => [name, slot.options[0]])),
      exercises: exercises.map(exercise => ({ anchor: exerciseAnchor(exercise), dataset: exercise.dataset, tags: exercise.tags ?? [] })),
    };
  });

  return { byActivity, backlinks, eventEntries, records, topicFolders, topicLinks, topicGraph };
}
