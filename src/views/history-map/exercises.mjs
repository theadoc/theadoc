import { lessonItems } from './scheduler.mjs';

const labels = { identify: 'identify', locate: 'locate', place: 'place', when: 'date' };

export default async function exercises({ lesson }) {
  const groups = await Promise.all(lesson.map(async dataset => {
    const content = await dataset.json('lesson.json');
    const types = new Set(lessonItems(dataset.id, content).map(item => item.type));
    return [...types].map(type => ({
      id: dataset.id + '-' + type, title: content.title + ': ' + labels[type], tags: [content.topic],
      dataset: { slot: 'lesson', id: dataset.id },
    }));
  }));
  return groups.flat();
}
