// When a guest last opened each view, kept in this browser's IndexedDB.
// Records are { view, at }, keyed by view. See storage.mjs.
let opening;
function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('theadoc-opened', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('views', { keyPath: 'view' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => {
    opening = undefined;
    throw error;
  });
  return opening;
}

/** @param {(store: IDBObjectStore) => IDBRequest | void} work @param {IDBTransactionMode} mode */
async function run(work, mode) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('views', mode);
    const request = work(transaction.objectStore('views'));
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

export const readOpened = () => run(store => store.getAll(), 'readonly');

/** Stores the open and drops all but the newest `keep` records. */
export function markOpened(view, at, keep) {
  return run(store => {
    store.put({ view, at });
    const all = store.getAll();
    all.onsuccess = () => {
      for (const { view: old } of all.result.sort((a, b) => b.at - a.at).slice(keep)) store.delete(old);
    };
  }, 'readwrite');
}

export const clearOpened = () => run(store => store.clear(), 'readwrite');
