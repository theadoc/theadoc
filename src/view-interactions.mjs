export const interactionModes = {
  setup: ['none', 'screen'],
  howTo: ['none', 'inline', 'panel'],
  settings: ['none', 'inline', 'panel'],
};

export function validateInteractions(view) {
  for (const [field, values] of Object.entries(interactionModes)) {
    if (!values.includes(view[field])) throw new Error(`Expected explicit ${field}: ${values.join(', ')}`);
  }
}

export function validateInteractionMarkup(view, markup) {
  validateInteractions(view);
  const tags = markup.replace(/<!--[\s\S]*?-->/g, '').match(/<[a-z][\w-]*(?:[^>"']|"[^"]*"|'[^']*')*>/gi) ?? [];
  const withMarker = name => tags.filter(tag => new RegExp(`\\sdata-vizint-${name}(?=[\\s=>])`).test(tag));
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
      if (mode === 'screen' && !/<button\b[^>]*\btype="submit"/.test(markup.slice(markup.indexOf(surfaces[0])).split('</dialog>')[0])) {
        throw new Error('setup: expected a submit action in the setup dialog');
      }
    } else if (surfaces.length || triggers.length || (mode === 'inline') !== Boolean(inline.length)) {
      throw new Error(`${field}: markup must match the declared ${mode} mode`);
    }
  }
}
