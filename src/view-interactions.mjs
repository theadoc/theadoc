export const interactionModes = {
  setup: ['none', 'screen'],
  howTo: ['none', 'inline', 'panel'],
  settings: ['none', 'inline', 'panel'],
};

export function validateInteractions(view) {
  for (const [field, values] of Object.entries(interactionModes)) {
    if (!values.includes(view[field])) throw new Error(`Expected explicit ${field}: ${values.join(', ')}`);
  }
  if (view.setup === 'screen' && view.howTo === 'panel') {
    throw new Error('howTo: put instructions inside the setup dialog');
  }
}

export const instructionParagraph = /(<p\b(?:[^>"']|"[^"]*"|'[^']*')*>)([^<]*)<\/p>/gi;
export const instructionMarker = /\sdata-vizint-how-to-inline(?=[\s=>])/;

export function instructionAssets(tag) {
  const asset = (name, extension) => {
    if (!new RegExp(`\\s${name}(?=[\\s=>])`).test(tag)) return;
    const filename = new RegExp(`\\s${name}="([\\w-]+(?:\\.[\\w-]+)*\\.${extension})"`).exec(tag)?.[1];
    if (!filename) throw new Error(`howTo: ${name} must name a local .${extension} file`);
    return filename;
  };
  const png = asset('data-vizint-illustration', 'png');
  const svg = asset('data-vizint-annotation', 'svg');
  if (svg && !png) throw new Error('howTo: an annotation requires a PNG illustration');
  return { png, svg };
}

export function validateInteractionMarkup(view, markup) {
  validateInteractions(view);
  markup = markup.replace(/<!--[\s\S]*?-->/g, '');
  const tags = markup.match(/<[a-z][\w-]*(?:[^>"']|"[^"]*"|'[^']*')*>/gi) ?? [];
  const withMarker = name => tags.filter(tag => new RegExp(`\\sdata-vizint-${name}(?=[\\s=>])`).test(tag));
  const dialogBody = tag => markup.slice(markup.indexOf(tag) + tag.length).split('</dialog>')[0];
  for (const [field, marker] of [['setup', 'setup'], ['howTo', 'how-to'], ['settings', 'settings']]) {
    const mode = view[field];
    const surfaces = withMarker(marker);
    const inline = withMarker(marker + '-inline');
    const triggers = withMarker('open-' + marker);
    if (mode === 'screen' || mode === 'panel') {
      if (surfaces.length !== 1 || !surfaces[0].startsWith('<dialog ') || !triggers.length) {
        throw new Error(`${field}: expected one dialog and at least one trigger`);
      }
      const id = /\sid="([^"]+)"/.exec(surfaces[0])?.[1];
      if (!id || triggers.some(tag => !tag.includes(`aria-controls="${id}"`))) {
        throw new Error(`${field}: triggers must identify their dialog with aria-controls`);
      }
      if (mode === 'screen' && !/<button\b[^>]*\btype="submit"/.test(dialogBody(surfaces[0]))) {
        throw new Error('setup: expected a submit action in the setup dialog');
      }
    } else if (surfaces.length || triggers.length || (mode === 'inline') !== Boolean(inline.length)) {
      throw new Error(`${field}: markup must match the declared ${mode} mode`);
    }
  }
  if (view.howTo === 'none') return;
  const paragraphs = [...markup.matchAll(instructionParagraph)].filter(([, tag]) => instructionMarker.test(tag));
  if (withMarker('how-to-inline').length !== 1 || paragraphs.length !== 1 || !paragraphs[0][2].trim()) {
    throw new Error('howTo: expected one marked paragraph of plain text');
  }
  const [paragraph, tag] = paragraphs[0];
  instructionAssets(tag);
  if (view.setup === 'screen') {
    const setupIntro = dialogBody(withMarker('setup')[0]).split(/<(?:dialog|form)\b/i)[0];
    if (!setupIntro.includes(paragraph)) {
      throw new Error('howTo: put instructions inside the setup dialog, before the form');
    }
  }
  if (view.howTo === 'panel') {
    const body = dialogBody(withMarker('how-to')[0]);
    if (!body.includes(paragraph) || !/^\s*<h2\b[^>]*>[^<]+<\/h2>\s*<button\b[^>]*\bdata-vizint-close(?=[\s=>])[^>]*>[^<]+<\/button>\s*$/.test(body.replace(paragraph, ''))) {
      throw new Error('howTo: a help dialog contains only a heading, the instruction paragraph and a close button');
    }
  }
}
