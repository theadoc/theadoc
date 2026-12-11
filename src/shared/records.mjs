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
