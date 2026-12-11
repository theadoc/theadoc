// The Zettelkasten, derived from the current note records: one root, notes
// that follow or branch from placed notes, and marks for whatever is off.

export const ROOT = 'zettelkasten-root';
export const EXCLUDE = 'no-zettelkasten';
export const FOLLOWS = 'follows';
export const BRANCHES = 'branches from';

/** @param {{ kind?: string, relation?: string }} ref */
export const isPlace = ref => ref.kind === 'note' && (ref.relation === FOLLOWS || ref.relation === BRANCHES);

/**
 * @param {{ id: string, title: string, tags: string[], places: { id: string, relation: string }[] }[]} notes
 */
export function outline(notes) {
  /** @type {Map<string, any>} */
  const entries = new Map(notes.map(note => [note.id, { ...note, marks: [], depth: 0 }]));
  const root = [...entries.values()].find(note => note.tags.includes(ROOT))?.id ?? null;
  /** @type {Map<string, string[]>} */
  const after = new Map();
  /** @type {Map<string, string[]>} */
  const under = new Map();
  const mark = (note, kind, target = null) => note.marks.push({ kind, target });

  for (const [id, note] of entries) {
    const { places, tags } = note;
    delete note.places;
    delete note.tags;
    const extra = tags.includes(ROOT) && id !== root;
    const excluded = tags.includes(EXCLUDE);
    note.place = places[0] ?? null;
    if (extra) mark(note, 'extraRoot');
    if (id === root) {
      note.status = 'root';
      if (places.length) mark(note, 'rootPlaced');
    } else if (places.length) {
      const [place] = places;
      const map = place.relation === FOLLOWS ? after : under;
      if (!map.has(place.id)) map.set(place.id, []);
      const siblings = map.get(place.id);
      if (places.length > 1) mark(note, 'placedTwice');
      if (excluded) mark(note, 'excludedPlaced');
      if (siblings.length && place.relation === FOLLOWS) mark(note, 'fork', place.id);
      siblings.push(id);
    } else {
      note.status = extra ? 'floating' : excluded ? 'excluded' : 'unplaced';
    }
  }

  for (const id of entries.keys()) {
    /** @type {Map<string, number>} */
    const path = new Map();
    let cursor = id;
    while (entries.has(cursor) && !('status' in entries.get(cursor)) && !path.has(cursor)) {
      path.set(cursor, path.size);
      cursor = entries.get(cursor).place.id;
    }
    if (path.has(cursor)) {
      const cycle = [...path.keys()].slice(path.get(cursor));
      const lowest = cycle.reduce((a, b) => (b < a ? b : a));
      mark(entries.get(lowest), 'cycle', entries.get(lowest).place.id);
    }
    const parentStatus = entries.get(cursor)?.status;
    const status = parentStatus === 'root' || parentStatus === 'attached' ? 'attached' : 'floating';
    if (path.size) {
      let reason = { unplaced: 'parentUnplaced', excluded: 'parentExcluded' }[parentStatus];
      if (!entries.has(cursor)) reason = 'parentMissing';
      if (reason) mark(entries.get([...path.keys()].at(-1)), reason, cursor);
    }
    for (const child of path.keys()) entries.get(child).status = status;
  }

  // Followers share a depth. Branches render below their parent, before its next follower.
  const rows = [];
  const stack = root ? [[root, 0]] : [];
  while (stack.length) {
    const [id, depth] = stack.pop();
    rows.push(id);
    entries.get(id).depth = depth;
    stack.push(...[...(after.get(id) ?? [])].reverse().map(child => [child, depth]));
    stack.push(...[...(under.get(id) ?? [])].reverse().map(child => [child, depth + 1]));
  }
  for (const [id, note] of entries) note.hasFollower = !!after.get(id)?.length;
  return { rows, entries: [...entries.values()] };
}
