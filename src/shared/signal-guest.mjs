// Signals of a guest, kept in this browser's IndexedDB.
import { addObservation, bucketKey, expired } from './signals.mjs';

let opening;
function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('theadoc-signals', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('buckets');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => {
    opening = undefined;
    throw error;
  });
  return opening;
}

export async function readSignals() {
  const db = await open();
  return new Promise((resolve, reject) => {
    const request = db.transaction('buckets').objectStore('buckets').getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveSignals(source, observed, at) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('buckets', 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    const store = transaction.objectStore('buckets');
    const request = store.getAll();
    request.onsuccess = () => {
      const current = new Map(request.result.map(bucket => [bucketKey(bucket), bucket]));
      for (const [key, bucket] of current) if (expired(bucket, at)) store.delete(key);
      for (const bucket of addObservation(key => current.get(key), source, observed, at)) store.put(bucket, bucketKey(bucket));
    };
  });
}

export async function clearSignals() {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('buckets', 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    transaction.objectStore('buckets').clear();
  });
}
