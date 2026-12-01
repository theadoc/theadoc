export default function exercises({ speech }) {
  return speech.map(({ id, title, meta }) => ({
    id: meta.language, title: 'Practice ' + title + ' tones', tags: [title, 'phonetics'],
    dataset: { slot: 'speech', id },
  }));
}
