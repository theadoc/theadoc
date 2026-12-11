// The notes queue: a few random notes to revisit, as theadoc-mobile picked
// them. Notes tagged `no-queue` never show; "Next" prefers notes not shown
// last time. Pure, so tests can pass their own random source.

export const NO_QUEUE = 'no-queue';
export const QUEUE_SIZE = 3;

/** @param {{ tags?: string[] }} note */
export const queued = note => !note.tags?.includes(NO_QUEUE);

/**
 * Picks up to three notes. Still-eligible ids in `keep` stay selected; the rest
 * are drawn at random, notes outside `avoid` first.
 * @template {{ id: string, tags?: string[] }} T
 * @param {T[]} notes
 * @param {{ keep?: string[], avoid?: Set<string>, random?: () => number }} [options]
 * @returns {T[]}
 */
export function pickQueue(notes, { keep = [], avoid = new Set(), random = Math.random } = {}) {
  const eligible = new Map(notes.filter(queued).map(note => [note.id, note]));
  const chosen = keep.filter(id => eligible.has(id)).slice(0, QUEUE_SIZE);
  const rest = [...eligible.keys()].filter(id => !chosen.includes(id));
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  rest.sort((a, b) => Number(avoid.has(a)) - Number(avoid.has(b)));
  chosen.push(...rest.slice(0, QUEUE_SIZE - chosen.length));
  return chosen.map(id => /** @type {T} */ (eligible.get(id)));
}
