export default function tprBoard(app, { datasets }) {
  const skill = code => ({ kind: 'skill', id: `key:${app}:tprboard/${code}/follow-instructions` });
  return {
    exercises: datasets.language.map(({ id, title, meta: { language } }) => ({
      id: language,
      title: `Follow instructions in ${title}`,
      dataset: { slot: 'language', id },
      records: [{ ...skill(language), name: `Follow spoken object-manipulation instructions in ${title}` }],
      practices: [{ target: skill(language) }],
      assesses: [{ target: skill(language) }],
    })),
  };
}
