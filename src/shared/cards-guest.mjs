// A guest's cards, kept in this browser's IndexedDB as card v1 records keyed
// by id. They never sync. Reviews go to guest progress. See storage.mjs.
let opening;
function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('theadoc-cards', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('cards', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => {
    opening = undefined;
    throw error;
  });
  return opening;
}

/** @param {(cards: IDBObjectStore) => IDBRequest} work @param {IDBTransactionMode} mode */
async function run(work, mode) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('cards', mode);
    const request = work(transaction.objectStore('cards'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

export const listCards = () => run(cards => cards.getAll(), 'readonly');
export const saveCard = card => run(cards => cards.put(card), 'readwrite');
export const deleteCard = id => run(cards => cards.delete(id), 'readwrite');
