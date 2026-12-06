import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export async function readActivityScript({ slug }) {
  const file = fileURLToPath(new URL(`../src/views/${slug}/activity.js`, import.meta.url));
  const source = await readFile(file, 'utf8');
  return { parts: [{ file, source }], source };
}
