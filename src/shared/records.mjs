// Records theadoc writes to Olymp in theadoc-core's shared formats
// (vendor/thia-gestalts). Pure, so scripts/gestalts.test.mjs can check each
// builder against the vendored schemas.
import { nameId } from './signals.mjs';

/**
 * The note written in a view, and the artifact for that view it relates to.
 * The artifact is named "theadoc: <title>" and carries the view's URL; with a
 * preview, also a thumbnail reference (its bytes go in the artifact's first file).
 * @param {{ text: string, view: { title: string, url: string, preview?: { mediaType: string } } }} input
 * @param {() => string} uuid
 */
export function noteRecords({ text, view }, uuid = () => crypto.randomUUID()) {
  const name = `theadoc: ${view.title}`;
  const artifact = { kind: 'artifact', id: nameId(name), name, primaryUrl: view.url };
  const thumbnail = view.preview && { id: uuid(), mediaType: view.preview.mediaType };
  const note = { kind: 'note', id: uuid(), text, related: [{ kind: 'artifact', id: artifact.id, relation: 'noted in' }] };
  return { note, artifact, thumbnail };
}

// The card v1 fields; scripts/gestalts.test.mjs checks them against the vendored schema.
export const CARD_KEYS = new Set(['kind', 'id', 'front', 'back', 'suspended', 'tags', 'about', 'related']);
const present = text => typeof text === 'string' && /\S/u.test(text);

/**
 * A card (card v1) from the editor's fields. Editing keeps the id and the
 * fields the editor doesn't show (`about`, `related`); an empty or false field
 * is left out. Throws when front or back is blank.
 * @param {{ front: string, back: string, tags?: string[], suspended?: boolean }} fields
 * @param {Record<string, any>} [existing]
 * @param {() => string} [uuid]
 */
export function cardRecord(fields, existing, uuid = () => crypto.randomUUID()) {
  if (!present(fields.front) || !present(fields.back)) throw Error('A card needs a front and a back.');
  const tags = [...new Set((fields.tags ?? []).map(tag => tag.trim()).filter(present))];
  const kept = Object.fromEntries(Object.entries(existing ?? {}).filter(([key]) => CARD_KEYS.has(key)));
  const card = { ...kept, kind: 'card', id: existing?.id ?? uuid(), front: fields.front, back: fields.back };
  delete card.tags;
  delete card.suspended;
  if (tags.length) card.tags = tags;
  if (fields.suspended) card.suspended = true;
  return card;
}

/** Tags typed as "a, b, c". @param {string} text */
export const parseTags = text => text.split(',').map(tag => tag.trim()).filter(present);

/**
 * A card review: a progress event of the view `cards` (theadoc-core doc/core.md).
 * @param {string} card @param {'again' | 'hard' | 'good' | 'easy'} grade @param {number} at
 */
export const reviewEvent = (card, grade, at, uuid = () => crypto.randomUUID()) =>
  ({ view: 'cards', id: uuid(), at, data: { card, grade, device: 'theadoc' } });
