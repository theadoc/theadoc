// Validates lesson.yml and publishes it as lesson.json.
import { readFile } from 'node:fs/promises';
import { parse } from 'yaml';
import { normalizeLesson } from '../../views/history-map/lesson.mjs';

export default async function deriveLesson({ dataset }) {
  const raw = parse(await readFile(new URL(`${dataset.id}/lesson.yml`, dataset.root), 'utf8'));
  return new Map([['lesson.json', new TextEncoder().encode(JSON.stringify(normalizeLesson(raw)))]]);
}
