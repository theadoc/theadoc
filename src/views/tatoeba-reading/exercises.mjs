export default function exercises({ target }) {
  return target.map(({ id, meta: { language, name } }) => ({
    id: 'reading-' + language, title: 'Read ' + name + ' sentences', tags: [name, 'reading'],
    dataset: { slot: 'target', id },
  }));
}
