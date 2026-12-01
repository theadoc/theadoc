export default async function exercises({ lesson }) {
  const dataset = lesson[0];
  const content = await dataset.json('lesson.json');
  return content.groups.map(group => ({
    id: 'brain-' + group.id, title: group.title, tags: ['neuroanatomy'],
  }));
}
