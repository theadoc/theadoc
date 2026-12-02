import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { instructionAssets, instructionMarker, instructionParagraph } from '../src/view-interactions.mjs';

export async function embedInstructionIllustration(markup, folder) {
  const paragraphs = new RegExp(`<!--[\\s\\S]*?-->|(?:${instructionParagraph.source})`, 'gi');
  for (const match of markup.matchAll(paragraphs)) {
    const [paragraph, tag] = match;
    if (!tag || !instructionMarker.test(tag)) continue;
    const { png, svg } = instructionAssets(tag);
    if (!png) continue;
    const [image, annotation] = await Promise.all([
      readFile(join(folder, png), 'base64'),
      svg && readFile(join(folder, svg), 'base64'),
    ]);
    const figure = '<figure class="theadoc-instruction-illustration" aria-hidden="true">' +
      `<img src="data:image/png;base64,${image}" alt="">` +
      (annotation ? `<img src="data:image/svg+xml;base64,${annotation}" alt="">` : '') +
      '</figure>';
    const end = match.index + paragraph.length;
    return { markup: markup.slice(0, end) + figure + markup.slice(end), instructionImages: true };
  }
  return { markup };
}
