import { compareSamples, expiredTag, tagKey } from './tags.mjs';

let opening;
function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('vizint-tags', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('samples');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => {
    opening = undefined;
    throw error;
  });
  return opening;
}

export async function readTags() {
  const db = await open();
  return new Promise((resolve, reject) => {
    const request = db.transaction('samples').objectStore('samples').getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveTags(samples, now) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('samples', 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    const store = transaction.objectStore('samples');
    const request = store.getAll();
    request.onsuccess = () => {
      const current = new Map(request.result.map(sample => [tagKey(sample), sample]));
      for (const [key, sample] of current) {
        if (expiredTag(sample, now)) {
          store.delete(key);
          current.delete(key);
        }
      }
      for (const sample of samples) {
        const key = tagKey(sample);
        const previous = current.get(key);
        if (!previous || compareSamples(sample, previous) < 0) store.put(sample, key);
      }
    };
  });
}
