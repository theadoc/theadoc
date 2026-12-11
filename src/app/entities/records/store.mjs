// The learner's records as the app pages see them: notes, lists, goal,
// Zettelkasten, plaintext inbox, academic sources and cards. Ported from
// theadoc-desktop's backend/store.py, which answered the same calls from a
// SQLite copy of the Olymp records.
//
// A store is made per call from a snapshot of the replica's current records
// and answers one read or plans one write. Writes collect their changes
// (`store.changes`); the host writes them to the replica in one batch, so the
// plan and the write see the same snapshot. Pure apart from `attachment`,
// `uuid` and `now`, so tests can run it on plain objects.
import { caseFold } from '../../../shared/signals.mjs';
import { SOURCE, artifactFor, entryArtifact, mergedBib, preview, validateBib } from './academic.mjs';
import { render } from './bibtex.mjs';
import { imageIds, imageReferences } from './record-files.mjs';
import { BRANCHES, EXCLUDE, FOLLOWS, ROOT, isPlace, outline } from './outline.mjs';

export const INBOX = 'gestalter-inbox-text';
export const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
export const GOAL = 'goal', PAST_GOAL = 'goal-past', PROGRESS = 'goal-progress';
const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?([+-]\d{2}:\d{2}|Z)$/u;
const LIST_TAG = /^list-[a-z0-9]+(-[a-z0-9]+)*$/u;
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

// Cards and learning events, in theadoc-core's formats. A card review is a
// learning event about `card:<id>` with a score of -2, -1, 1 or 2 (again, hard, good, easy).
export const CARD_KEYS = new Set(['kind', 'id', 'front', 'frontImage', 'back', 'backImage', 'suspended', 'tags', 'about', 'related']);
const CARD_SIDES = ['front', 'back'];
const SCORES = [-2, -1, 1, 2];
const EARLIEST_EVENT = 1735689600000; // 2025-01-01 UTC; earlier events come from an unset clock

/** The calls pages make, by whether they change records. */
export const READS = ['listNotes', 'linkTargets', 'getNote', 'getImage', 'zettelkasten', 'listInbox', 'getInboxItem',
  'listLists', 'getGoal', 'sourceLibrary', 'previewBibtex', 'sourceLinks', 'sourceDetails', 'exportBibtex', 'listCards'];
export const WRITES = ['saveNote', 'deleteNote', 'link', 'attachImage', 'detachImage', 'placeNote', 'importInbox',
  'deferInbox', 'removeInbox', 'restoreRecord', 'importSources', 'saveSource', 'deleteSource', 'editSourceLinks',
  'reconcileSource', 'addAnnotation', 'saveList', 'startGoal', 'addProgress', 'saveCard', 'deleteCard', 'reviewCard'];

const fail = message => { throw new Error(message); };
const present = text => typeof text === 'string' && text.trim() !== '';
const isString = value => typeof value === 'string';
const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const clone = value => structuredClone(value);
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const unique = items => [...new Set(items)];
/** SQLite's NOCASE: ASCII letters only. */
const nocase = text => (text ?? '').replace(/[A-Z]/gu, char => char.toLowerCase());
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const toBase64 = bytes => btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
const fromBase64 = text => {
  if (!/^[A-Za-z0-9+/]*={0,2}$/u.test(text) || text.length % 4) fail('Invalid image data.');
  return Uint8Array.from(atob(text), char => char.charCodeAt(0));
};

export function headline(note) {
  const title = isString(note.title) ? note.title.trim() : '';
  if (title) return title;
  const first = isString(note.text) ? note.text.split(/\r\n|\r|\n/u).map(line => line.trim()).find(Boolean) ?? '' : '';
  return first.replace(/^(#{1,6}\s+|>\s*|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/u, '');
}

/** list-grocery-items -> Grocery Items */
export const listTitle = tag => tag.slice('list-'.length).split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');

/** Grocery items! -> list-grocery-items */
export function listTag(title) {
  const slug = isString(title) ? caseFold(title).replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '') : '';
  if (!slug) fail('Give the list a title.');
  return 'list-' + slug;
}

const newNoteId = id => (isString(id) && UUID4.test(id) ? id : fail('Invalid note ID.'));

export function mediaType(data) {
  const starts = (...bytes) => bytes.every((byte, i) => data[i] === byte);
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x47, 0x49, 0x46, 0x38) && (data[4] === 0x37 || data[4] === 0x39) && data[5] === 0x61) return 'image/gif';
  if (starts(0x52, 0x49, 0x46, 0x46) && String.fromCharCode(...data.slice(8, 12)) === 'WEBP') return 'image/webp';
  return fail('Choose a PNG, JPEG, GIF, or WebP image.');
}

function identity(record) {
  if (!isObject(record)) fail('Expected a record object.');
  const { kind, id } = record;
  if (!present(kind) || !present(id)) fail('Every record needs a kind and ID.');
  return [kind, id];
}

const cardId = id => (isString(id) && id ? id : fail('Invalid card ID.'));
const keyOf = (kind, id) => JSON.stringify([kind, id]);

/**
 * @param {{ value: any, files?: string[][] }[]} heads the live records, newest first, each with its Olymp files
 * @param {{ attachment?: (file: string[]) => Promise<Uint8Array>, uuid?: () => string, now?: () => number }} [io]
 */
export function createStore(heads, { attachment = async () => fail('Image data is unavailable.'),
  uuid = () => crypto.randomUUID(), now = () => Date.now() } = {}) {
  /** @type {Map<string, any>} newest first, as heads came */
  const records = new Map();
  /** image id -> where its bytes are: a file of a stored record, or bytes attached in this call */
  const images = new Map();
  for (const { value, files = [] } of heads) {
    if (!isObject(value) || !present(value.kind) || !present(value.id)) continue;
    records.set(keyOf(value.kind, value.id), clone(value));
    imageReferences(value).forEach((ref, i) => {
      if (files[i] && !images.has(ref.id)) images.set(ref.id, { mediaType: ref.mediaType, file: files[i] });
    });
  }
  /** @type {Map<string, any>} kind/id -> record, or null for a deletion */
  const changes = new Map();

  const get = (kind, id) => {
    const record = records.get(keyOf(kind, id));
    return record === undefined ? null : clone(record);
  };
  const put = record => {
    const key = keyOf(...identity(record));
    if (!records.has(key)) {
      // A new record is the newest.
      const rest = [...records];
      records.clear();
      records.set(key, clone(record));
      for (const [k, v] of rest) records.set(k, v);
    } else records.set(key, clone(record));
    changes.set(key, clone(record));
  };
  const remove = (kind, id) => {
    const key = keyOf(kind, id);
    if (records.delete(key)) changes.set(key, null);
  };
  const all = kind => [...records.values()].filter(record => record.kind === kind).map(clone);
  const notes = () => all('note');
  const hasImage = id => images.has(id);
  async function imageBytes(id) {
    const image = images.get(id) ?? fail('Image data is unavailable.');
    return image.bytes ?? attachment(image.file);
  }

  const label = ref => {
    const [kind, id] = identity(ref);
    const target = get(kind, id);
    if (target === null) return null;
    if (kind === 'note') return headline(target);
    return target.name || target.statement || id;
  };

  /** The URL and stored thumbnail of a related artifact, for display. */
  function artifactLinks(ref) {
    if (ref.kind !== 'artifact') return {};
    const artifact = get('artifact', ref.id) ?? {};
    const links = {};
    if (isString(artifact.primaryUrl)) links.primaryUrl = artifact.primaryUrl;
    if (isObject(artifact.thumbnail) && hasImage(artifact.thumbnail.id)) links.thumbnail = artifact.thumbnail;
    return links;
  }

  function note(id) {
    const record = get('note', id);
    if (record === null) return null;
    return {
      ...record,
      attachments: (record.attachments ?? []).map(ref => ({ ...ref, name: null })),
      related: (record.related ?? []).map(ref => ({ ...ref, label: label(ref), ...artifactLinks(ref) })),
    };
  }

  const requireNote = id => get('note', id) ?? fail('This note has been deleted.');
  const taggedNotes = tag => notes().filter(note => (note.tags ?? []).includes(tag));
  const listSources = () => all(SOURCE)
    .sort((a, b) => compare(nocase(a.citationKey), nocase(b.citationKey)) || compare(a.id, b.id));

  function goal() {
    const goals = taggedNotes(GOAL);
    if (!goals.length) return null;
    const [active] = goals;
    const parsed = /^\s*[+-]?\d+\s*$/u.test(active.extra ?? '') ? Number.parseInt(active.extra, 10) : 0;
    const progress = taggedNotes(PROGRESS)
      .filter(note => (note.related ?? []).some(ref => ref.kind === 'note' && ref.id === active.id))
      .map(note => ({ id: note.id, description: note.text ?? '', at: note.extra ?? '' }))
      .sort((a, b) => compare(b.at, a.at));
    return { id: active.id, content: active.text ?? '', target: parsed, progress };
  }

  function zettelkasten() {
    return outline(notes().sort((a, b) => compare(a.id, b.id)).map(note => ({
      id: note.id, title: headline(note), tags: note.tags ?? [],
      places: (note.related ?? []).filter(isPlace).map(ref => ({ id: ref.id, relation: ref.relation })),
    })));
  }

  function lists() {
    /** Lists are not records: each valid list-* tag on notes forms one. */
    const found = new Map();
    for (const note of notes()) {
      const title = isString(note.title) ? note.title : '';
      for (const tag of unique(note.tags ?? [])) {
        if (isString(tag) && LIST_TAG.test(tag)) {
          if (!found.has(tag)) found.set(tag, []);
          found.get(tag).push({ id: note.id, title, label: headline(note) });
        }
      }
    }
    return [...found].map(([tag, members]) => ({ tag, title: listTitle(tag), notes: members }))
      .sort((a, b) => compare(caseFold(a.title), caseFold(b.title)) || compare(a.tag, b.tag));
  }

  function checkSourceKeys(sources, existing = []) {
    const keys = new Set([...existing].map(entry => caseFold(entry.citationKey)));
    for (const source of sources) {
      const folded = caseFold(source.citationKey);
      if (keys.has(folded)) {
        fail(`The citation key ${source.citationKey} is already in use. Choose a different key or reconcile the entries.`);
      }
      keys.add(folded);
    }
  }

  const artifactReference = id => (get('artifact', id) === null ? fail('This artifact is unavailable.') : { kind: 'artifact', id });

  function sourceRecord(entry, previous) {
    const values = validateBib(entry);
    let ref;
    if (previous && values.fields.title === previous.fields.title) ref = previous.artifact;
    else {
      const artifact = entryArtifact(values);
      if (get('artifact', artifact.id) === null) put(artifact);
      ref = { kind: 'artifact', id: artifact.id };
    }
    const record = previous ?? { kind: SOURCE, id: uuid() };
    for (const field of ['aliases', 'tags']) {
      if (field in entry) {
        const items = entry[field];
        if (!Array.isArray(items) || items.some(item => !present(item))) fail(`Invalid ${field}.`);
        values[field] = unique(items);
      }
    }
    if ('extra' in entry) {
      if (!isString(entry.extra)) fail('Invalid extra text.');
      values.extra = entry.extra;
    }
    return { ...record, ...values, artifact: ref };
  }

  function currentSource(snapshot) {
    const current = get(SOURCE, snapshot.id);
    if (current === null || !equal(current, snapshot)) fail('This entry changed. Reopen it before saving.');
    return current;
  }

  const requireInboxItem = id => get(INBOX, id) ?? fail('This imported text is unavailable.');

  async function sha256Hex(bytes) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  }

  const calls = {
    // Notes

    listNotes(query = '') {
      const needle = caseFold(query.trim());
      return notes().filter(note => caseFold([note.title ?? '', note.text ?? '',
        note.aliases === undefined ? '' : JSON.stringify(note.aliases)].join('\n')).includes(needle))
        .map(note => ({ id: note.id, title: headline(note) }));
    },

    getNote: note,

    saveNote(id, text, create = false, inboxId = null, artifactId = null) {
      const patch = isString(text) ? { text } : text;
      if (!isObject(patch) || Object.keys(patch).some(field => !['title', 'text', 'extra', 'aliases', 'tags'].includes(field))) {
        fail('Invalid note fields.');
      }
      for (const [field, value] of Object.entries(patch)) {
        if (field === 'aliases' || field === 'tags') {
          if (!Array.isArray(value) || value.some(item => !present(item))) fail(`Invalid ${field}.`);
        } else if (!isString(value) || value.length > 1_000_000) fail(`Invalid note ${field}.`);
      }
      let record = get('note', id);
      if (record === null && create) {
        newNoteId(id);
        record = { kind: 'note', id };
        if (inboxId !== null) {
          const item = requireInboxItem(inboxId);
          item.notes = [...(item.notes ?? []), id];
          put(item);
        }
        if (artifactId !== null) record.related = [artifactReference(artifactId)];
      }
      if (record === null) fail('This note has been deleted.');
      Object.assign(record, patch);
      if (!['title', 'text', 'extra'].some(field => present(record[field]))
        && !['aliases', 'tags', 'attachments', 'related'].some(field => record[field]?.length)) {
        fail('Add some content before saving the note.');
      }
      put(record);
      return note(record.id);
    },

    /** Returns what undo needs: the stored record and its image bytes. */
    async deleteNote(id) {
      const record = requireNote(id);
      const saved = [];
      for (const ref of record.attachments ?? []) {
        if (hasImage(ref.id)) {
          saved.push({ id: ref.id, name: null, mediaType: images.get(ref.id).mediaType, data: toBase64(await imageBytes(ref.id)) });
        }
      }
      remove('note', id);
      return { record, images: saved };
    },

    /** Undo a deletion. Only puts back records that are still absent. */
    restoreRecord(record, restored = []) {
      const [kind, id] = identity(record);
      if (![('note'), INBOX, SOURCE].includes(kind)) fail('This record cannot be restored.');
      if (get(kind, id) !== null) fail('This record already exists again.');
      if (kind === SOURCE) checkSourceKeys([record], listSources());
      for (const image of kind === 'note' ? restored : []) {
        const bytes = fromBase64(image.data);
        images.set(image.id, { mediaType: mediaType(bytes), bytes });
      }
      put(record);
    },

    linkTargets(query = '') {
      const needle = caseFold(query.trim());
      return [...records.values()]
        .filter(record => ['note', 'artifact', 'topic'].includes(record.kind) && caseFold(JSON.stringify(record)).includes(needle))
        .slice(0, 50)
        .map(record => ({ id: record.id, kind: record.kind, label: record.kind === 'note' ? headline(record) : record.name }))
        .filter(target => target.label);
    },

    link(id, kind, target, removeLink = false, relation = null) {
      if (relation !== null && (!isString(relation) || relation === FOLLOWS || relation === BRANCHES)) {
        fail('Choose a regular relationship label.');
      }
      const record = requireNote(id);
      let refs = record.related ?? [];
      const same = ref => !isPlace(ref) && equal(identity(ref), [kind, target]);
      if (removeLink) refs = refs.filter(ref => !same(ref));
      else if (!(kind === 'note' && target === id)) {
        let match = refs.find(same);
        if (!match) {
          if (get(kind, target) === null) fail('This record is unavailable.');
          match = { kind, id: target };
          refs.push(match);
        }
        if (relation) match.relation = relation;
        else if (relation === '') delete match.relation;
      }
      record.related = refs;
      put(record);
      return note(id);
    },

    async attachImage(id, name, encoded) {
      if (!isString(encoded) || encoded.length > 4 * Math.floor((MAX_IMAGE_BYTES + 2) / 3)) {
        fail('Images must be no larger than 12 MiB.');
      }
      const bytes = fromBase64(encoded);
      if (bytes.length > MAX_IMAGE_BYTES) fail('Images must be no larger than 12 MiB.');
      const type = mediaType(bytes);
      const record = requireNote(id);
      const digest = await sha256Hex(bytes);
      const refs = record.attachments ?? (record.attachments = []);
      // The same picture twice on one note stays one attachment.
      for (const ref of refs) {
        if (hasImage(ref.id) && await sha256Hex(await imageBytes(ref.id)) === digest) return note(id);
      }
      const key = uuid();
      images.set(key, { mediaType: type, bytes });
      refs.push({ id: key, mediaType: type });
      put(record);
      return note(id);
    },

    detachImage(id, imageId) {
      const record = requireNote(id);
      record.attachments = (record.attachments ?? []).filter(ref => ref.id !== imageId);
      put(record);
      return note(id);
    },

    async getImage(id) {
      const image = images.get(id) ?? fail('Image data is unavailable.');
      return `data:${image.mediaType};base64,${toBase64(await imageBytes(id))}`;
    },

    // Lists

    listLists: lists,

    /** Renames the list tag on every member and patches the given note titles in one write. */
    saveList(tag, title, members) {
      if (!isString(tag) || !LIST_TAG.test(tag)) fail('Unknown list.');
      const renamed = listTag(title);
      if (!Array.isArray(members) || members.some(entry => !isObject(entry) || !isString(entry.id)
        || !isString(entry.title) || entry.title.length > 1_000_000)) fail('Invalid list notes.');
      const titles = new Map(members.map(entry => [entry.id, entry.title]));
      const tagged = taggedNotes(tag);
      if (!tagged.length) fail('This list no longer exists.');
      const ids = new Set(tagged.map(note => note.id));
      if ([...titles.keys()].some(id => !ids.has(id))) fail('A note left this list. Reopen it before editing.');
      for (const member of tagged) {
        const record = clone(member);
        if (renamed !== tag) record.tags = unique(member.tags.map(item => (item === tag ? renamed : item)));
        if (titles.has(member.id) && titles.get(member.id) !== (member.title || '')) record.title = titles.get(member.id);
        if (!equal(record, member)) put(record);
      }
      return lists();
    },

    // Goal

    getGoal: goal,

    /** Retires the active goal (goal -> goal-past) and starts a new one at zero progress. */
    startGoal(id, content, target) {
      newNoteId(id);
      if (!present(content) || content.length > 1_000_000) fail('Describe the goal.');
      if (!Number.isInteger(target) || target < 1 || target > 1_000_000) fail('Set a target of at least 1.');
      if (get('note', id) !== null) fail('This note already exists.');
      for (const old of taggedNotes(GOAL)) {
        old.tags = unique(old.tags.map(tag => (tag === GOAL ? PAST_GOAL : tag)));
        put(old);
      }
      put({ kind: 'note', id, text: content.trim(), extra: String(target), tags: [GOAL] });
      return goal();
    },

    /** One note per unit of progress: text is the description, extra the local timestamp. */
    addProgress(id, goalId, description, at) {
      newNoteId(id);
      if (!present(description) || description.length > 10_000) fail('Describe the progress.');
      if (!isString(at) || !LOCAL_TIME.test(at)) fail('Invalid progress time.');
      const active = isString(goalId) ? get('note', goalId) : null;
      if (active === null || !(active.tags ?? []).includes(GOAL)) fail('This goal is no longer active.');
      if (get('note', id) !== null) fail('This note already exists.');
      put({ kind: 'note', id, text: description.trim(), extra: at, tags: [PROGRESS], related: [{ kind: 'note', id: goalId }] });
      return goal();
    },

    // Zettelkasten

    zettelkasten,

    placeNote(id, action, target = null) {
      const record = requireNote(id);
      const entries = new Map(zettelkasten().entries.map(entry => [entry.id, entry]));
      const { status } = entries.get(id);
      const refs = record.related ?? [];
      const tags = record.tags ?? [];
      if (action === 'root') {
        if (status !== 'unplaced' || [...entries.values()].some(entry => entry.status === 'root')) {
          fail('Choose an unplaced note while the outline has no root.');
        }
        record.tags = [...tags, ROOT];
      } else if (action === 'clearRoot') record.tags = tags.filter(tag => tag !== ROOT);
      else if (action === 'exclude') {
        if (status !== 'unplaced') fail('Only unplaced notes can be excluded.');
        record.tags = [...tags, EXCLUDE];
      } else if (action === 'include') record.tags = tags.filter(tag => tag !== EXCLUDE);
      else if (action === 'unplace') record.related = refs.filter(ref => !isPlace(ref));
      else if (action === FOLLOWS || action === BRANCHES) {
        const parent = entries.get(target);
        if (status === 'root' || status === 'excluded' || !parent || !['root', 'attached'].includes(parent.status)) {
          fail('Choose a placed target and a note eligible for placement.');
        }
        for (let cursor = parent; ; cursor = entries.get(cursor.place.id)) {
          if (cursor.id === id) fail('This placement would create a cycle.');
          if (cursor.status === 'root') break;
        }
        if (action === FOLLOWS && parent.hasFollower && [...entries.values()].some(entry => entry.id !== id
          && entry.status !== 'root' && equal(entry.place, { id: target, relation: FOLLOWS }))) {
          fail('A note already follows this target.');
        }
        record.related = [...refs.filter(ref => !isPlace(ref)), { kind: 'note', id: target, relation: action }];
        record.tags = tags.filter(tag => tag !== ROOT && tag !== EXCLUDE);
      } else fail('Unknown placement action.');
      put(record);
      return note(id);
    },

    // Plaintext inbox

    async importInbox(files) {
      let added = 0, duplicates = 0;
      for (const file of files) {
        const { name, text, digest } = file ?? {};
        if (!present(name) || !present(text) || !isString(digest) || !/^[0-9a-f]{64}$/u.test(digest)) {
          fail('Invalid plaintext import.');
        }
        const id = await sha256Hex(new TextEncoder().encode(`${name}\0${digest}`));
        if (get(INBOX, id) === null) {
          put({ kind: INBOX, id, name, text });
          added += 1;
        } else duplicates += 1;
      }
      return { added, duplicates };
    },

    listInbox() {
      // NULL deferredAt first, as SQLite sorts.
      return all(INBOX).map(item => ({ id: item.id, name: item.name ?? null, deferredAt: item.deferredAt ?? null }))
        .sort((a, b) => ((a.deferredAt === null ? -Infinity : a.deferredAt) - (b.deferredAt === null ? -Infinity : b.deferredAt))
          || compare(nocase(a.name), nocase(b.name)) || compare(a.id, b.id));
    },

    getInboxItem(id) {
      const item = get(INBOX, id);
      if (item === null) return null;
      const linked = (item.notes ?? []).map(noteId => ({ id: noteId, title: label({ kind: 'note', id: noteId }) }))
        .filter(entry => entry.title !== null);
      return { ...item, notes: linked };
    },

    deferInbox(id) {
      const item = requireInboxItem(id);
      item.deferredAt = now();
      put(item);
    },

    removeInbox(id) {
      const item = requireInboxItem(id);
      remove(INBOX, id);
      return item;
    },

    // Academic sources

    previewBibtex: preview,

    sourceLibrary() {
      const artifacts = all('artifact').sort((a, b) => compare(nocase(a.name), nocase(b.name)) || compare(a.id, b.id));
      return { entries: listSources(), artifacts };
    },

    exportBibtex() {
      const sources = listSources();
      checkSourceKeys(sources);
      return render(sources.map(validateBib));
    },

    sourceLinks(artifactId) {
      return {
        artifact: get('artifact', artifactId),
        notes: notes().filter(note => (note.related ?? []).some(ref => ref.kind === 'artifact' && ref.id === artifactId))
          .map(note => ({ id: note.id, title: headline(note) })),
        annotations: all('annotation').filter(record => record.target?.kind === 'artifact' && record.target?.id === artifactId),
        ...artifactLinks({ kind: 'artifact', id: artifactId }),
      };
    },

    importSources(entries) {
      const sources = entries.map(entry => sourceRecord(entry));
      checkSourceKeys(sources, listSources());
      sources.forEach(put);
      return sources;
    },

    saveSource(snapshot, entry) {
      const current = get(SOURCE, snapshot.id);
      const fields = ['citationKey', 'bibtexType', 'fields', 'artifact', 'aliases', 'tags', 'extra'];
      if (current === null || fields.some(field => !equal(current[field], snapshot[field]))) {
        fail('This entry changed. Reopen it before saving.');
      }
      const source = sourceRecord(entry, current);
      checkSourceKeys([source], listSources().filter(row => row.id !== source.id));
      put(source);
      return source;
    },

    sourceDetails(id) {
      const source = get(SOURCE, id);
      if (source === null) return null;
      return {
        claims: (source.claims ?? []).map(note).filter(Boolean),
        topics: Object.entries(source.topics ?? {}).map(([key, strength]) => ({ id: key, strength, name: get('topic', key)?.name ?? key })),
      };
    },

    editSourceLinks(id, action, target, value = null) {
      const source = get(SOURCE, id) ?? fail('This citation is unavailable.');
      if (['addClaim', 'attachClaim', 'detachClaim'].includes(action)) {
        const claims = source.claims ?? (source.claims = []);
        if (action === 'addClaim') {
          if (!present(value) || value.length > 1_000_000) fail('Write a claim before adding it.');
          if (!isString(target) || !UUID4.test(target) || get('note', target) !== null) fail('Invalid or occupied claim note ID.');
          put({ kind: 'note', id: target, text: value });
        } else if (action === 'attachClaim') requireNote(target);
        if (action === 'detachClaim') source.claims = claims.filter(key => key !== target);
        else if (!claims.includes(target)) claims.push(target);
      } else if (['addTopic', 'setStrength', 'detachTopic'].includes(action)) {
        const topics = source.topics ?? (source.topics = {});
        if (action === 'addTopic') {
          const topic = { ...artifactFor(target), kind: 'topic' };
          if (get('topic', topic.id) === null) put(topic);
          if (!(topic.id in topics)) topics[topic.id] = 1;
        } else if (action === 'detachTopic') delete topics[target];
        else if (Object.hasOwn(topics, target) && typeof value === 'number' && value >= 0 && value <= 1) topics[target] = value;
        else fail('Choose a linked topic and a strength between zero and one.');
      } else fail('Unknown citation action.');
      put(source);
    },

    deleteSource(snapshot) {
      const record = currentSource(snapshot);
      remove(SOURCE, record.id);
      return record;
    },

    reconcileSource(snapshot, incoming, takeFields, takeKey = false, takeType = false, stored = false) {
      const current = currentSource(snapshot);
      const other = stored ? currentSource(incoming) : validateBib(incoming);
      if (stored && current.id === other.id) fail('Choose two different entries.');
      const source = sourceRecord(mergedBib(current, other, takeFields, takeKey, takeType), current);
      const replaced = new Set(stored ? [current.id, other.id] : [current.id]);
      checkSourceKeys([source], listSources().filter(row => !replaced.has(row.id)));
      put(source);
      if (stored) remove(SOURCE, other.id);
      return source;
    },

    addAnnotation(artifactId, text, locator = '') {
      if (!present(text) || text.length > 1_000_000) fail('Write some annotation text (up to one million characters).');
      if (!isString(locator)) fail('Enter a text locator.');
      const record = { kind: 'annotation', id: uuid(), text, target: artifactReference(artifactId) };
      if (locator.trim()) record.locator = locator.trim();
      put(record);
      return record;
    },

    // Cards

    /** All cards, and every learning event about one, for the cards page to schedule. */
    listCards() {
      return {
        cards: all('card'),
        events: all('learningEvent').filter(event => (event.about ?? []).some(about => isString(about?.ref)
          && about.ref.slice(0, 5).toLowerCase() === 'card:')),
      };
    },

    /** Creates a card, or edits the one with `id`, keeping the fields the editor doesn't show. */
    saveCard(fields, id = null) {
      if (!isObject(fields) || !CARD_SIDES.every(side => fields[side] == null || isString(fields[side]))) fail('Invalid card fields.');
      const tags = fields.tags ?? [];
      if (!Array.isArray(tags) || !tags.every(isString)) fail('Invalid tags.');
      const existing = id !== null ? get('card', cardId(id)) : null;
      if (id !== null && existing === null) fail('This card no longer exists.');
      const card = Object.fromEntries(Object.entries(existing ?? {}).filter(([key]) => CARD_KEYS.has(key)));
      delete card.tags;
      delete card.suspended;
      Object.assign(card, { kind: 'card', id: id ?? uuid() });
      for (const side of CARD_SIDES) {
        if (present(fields[side])) card[side] = fields[side];
        else {
          delete card[side];
          if (!(`${side}Image` in card)) fail('A card needs a front and a back.');
        }
      }
      const kept = unique(tags.map(tag => tag.trim()).filter(present));
      if (kept.length) card.tags = kept;
      if (fields.suspended === true) card.suspended = true;
      if (!equal(card, existing)) put(card);
      return card;
    },

    /** Deletes the card; its review events stay and are ignored. */
    deleteCard(id) {
      remove('card', cardId(id));
    },

    /** Records one review as a learning event, written once and never changed. */
    reviewCard(card, score, at) {
      if (!SCORES.includes(score) || !Number.isInteger(at) || at < EARLIEST_EVENT) fail('Invalid review.');
      const event = { kind: 'learningEvent', id: uuid(), at, about: [{ ref: 'card:' + cardId(card) }], score, source: 'theadoc/cards' };
      if (get('card', card) === null) fail('This card no longer exists.');
      put(event);
      return event;
    },
  };

  return {
    ...calls,
    /** What a write changed: records to put (or null to delete), in order. */
    get changes() { return [...changes.values()].map((value, i) => ({ key: [...changes.keys()][i], value })); },
    /** Bytes for an image a changed record references; undefined when unknown. */
    async imageBytes(id) { return images.has(id) ? imageBytes(id) : undefined; },
    imageIds,
  };
}
