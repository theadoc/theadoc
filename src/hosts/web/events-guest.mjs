// A guest's learning events, kept in this browser's IndexedDB by id. They
// never sync. See storage.mjs.
let opening;
function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('theadoc-learning-events', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('events', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => {
    opening = undefined;
    throw error;
  });
  return opening;
}

/** @param {(events: IDBObjectStore) => IDBRequest} work @param {IDBTransactionMode} mode */
async function run(work, mode) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('events', mode);
    const request = work(transaction.objectStore('events'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

export const readEvents = () => run(events => events.getAll(), 'readonly');
export const saveEvent = event => run(events => events.add(event), 'readwrite').catch(error => {
  if (error?.name !== 'ConstraintError') throw error; // already saved
});
