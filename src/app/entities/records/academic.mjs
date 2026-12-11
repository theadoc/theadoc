// Citation data and the shared artifact identity it points to. Ported from
// theadoc-desktop's backend/academic.py.
import { caseFold, nameId, tidy } from '../../../shared/signals.mjs';
import { DIRECTIVES, FIELD, Reader, TOKEN, TYPE, displayTitle, fullMatch, validValue } from './bibtex.mjs';

export const SOURCE = 'gestalter-academic-source';
export const MAX_BIB_BYTES = 16 * 1024 * 1024;
const bytes = text => new TextEncoder().encode(text).length;

/** The artifact (theadoc-core name identity) for a work called `name`. @param {string} name */
export function artifactFor(name) {
  if (!name.isWellFormed()) throw new Error('Give the artifact a name without broken characters.');
  if (!caseFold(tidy(name))) throw new Error('Give the artifact a name.');
  return { kind: 'artifact', id: nameId(name), name };
}

/** @param {{ citationKey?: unknown, bibtexType?: unknown, fields?: unknown }} entry */
export function validateBib(entry) {
  const { citationKey: key, bibtexType: type, fields } = entry;
  if (typeof key !== 'string' || !fullMatch(TOKEN, key)) {
    throw new Error('Enter a valid BibTeX citation key with no spaces or delimiters.');
  }
  if (typeof type !== 'string' || !fullMatch(TYPE, type) || DIRECTIVES.has(type.toLowerCase())) {
    throw new Error('Enter a valid BibTeX entry type.');
  }
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new Error('Expected BibTeX fields.');
  if (Object.keys(fields).some(name => !fullMatch(FIELD, name) || name !== name.toLowerCase())) {
    throw new Error('Use lowercase BibTeX field names.');
  }
  for (const [name, value] of Object.entries(fields)) {
    if (!validValue(value)) throw new Error(`Check the brace grouping in the ${name} field.`);
  }
  if (Object.values(fields).reduce((sum, value) => sum + bytes(value), 0) > MAX_BIB_BYTES) {
    throw new Error('A BibTeX entry must be no larger than 16 MiB.');
  }
  return { citationKey: key, bibtexType: type.toLowerCase(), fields };
}

/** @param {{ citationKey: string, fields: Record<string, string> }} entry */
export function entryArtifact(entry) {
  const title = displayTitle(entry.fields.title ?? '');
  return artifactFor(tidy(title) ? title : entry.citationKey);
}

/** @param {unknown} text */
export function preview(text) {
  if (typeof text !== 'string' || bytes(text) > MAX_BIB_BYTES) {
    throw new Error('The BibTeX input must be no larger than 16 MiB.');
  }
  return new Reader(text).entries().map(entry => ({ ...entry, work: entryArtifact(entry) }));
}

export function mergedBib(current, incoming, takeFields, takeKey, takeType) {
  const fields = { ...current.fields };
  for (const [name, value] of Object.entries(incoming.fields)) {
    if (!(name in fields) || takeFields.includes(name)) fields[name] = value;
  }
  return {
    citationKey: (takeKey ? incoming : current).citationKey,
    bibtexType: (takeType ? incoming : current).bibtexType,
    fields,
  };
}
