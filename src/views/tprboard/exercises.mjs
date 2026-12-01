export default function exercises({ language }) {
  return language.map(({ id, title, meta }) => ({
    id: meta.language, title: 'Follow instructions in ' + title, tags: [title],
    dataset: { slot: 'language', id },
  }));
}
