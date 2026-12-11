// A guest's notes, kept in this browser's IndexedDB. They never sync.
// `notes` holds { id, at, note }, keyed by note id; `artifacts` holds
// { id, artifact, thumbnail?: Blob }, keyed by artifact id. See storage.mjs.
let opening;
function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('theadoc-notes', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('notes', { keyPath: 'id' });
      request.result.createObjectStore('artifacts', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => {
    opening = undefined;
    throw error;
  });
  return opening;
}

/** @param {(stores: { notes: IDBObjectStore, artifacts: IDBObjectStore }) => IDBRequest | void} work @param {IDBTransactionMode} mode */
async function run(work, mode) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['notes', 'artifacts'], mode);
    const request = work({ notes: transaction.objectStore('notes'), artifacts: transaction.objectStore('artifacts') });
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

/** Stores the note, and the artifact unless one with its id is already kept. */
export function addNote(note, artifact, thumbnail, at) {
  return run(({ notes, artifacts }) => {
    notes.put({ id: note.id, at, note });
    const known = artifacts.getKey(artifact.id);
    known.onsuccess = () => {
      if (known.result === undefined) artifacts.put({ id: artifact.id, artifact, thumbnail });
    };
  }, 'readwrite');
}

/** @returns {Promise<{ note: any, artifact?: any, thumbnail?: Blob }[]>} newest first */
export async function listNotes() {
  const [notes, artifacts] = await run(({ notes, artifacts }) => {
    const all = { result: [] };
    const n = notes.getAll();
    const a = artifacts.getAll();
    a.onsuccess = () => { all.result = [n.result, a.result]; };
    return all;
  }, 'readonly');
  const byId = new Map(artifacts.map(entry => [entry.id, entry]));
  return notes.sort((a, b) => b.at - a.at).map(({ note }) => {
    const ref = note.related?.find(item => item.kind === 'artifact');
    const entry = ref && byId.get(ref.id);
    return { note, artifact: entry?.artifact, thumbnail: entry?.thumbnail };
  });
}

export const deleteNote = id => run(({ notes }) => notes.delete(id), 'readwrite');
