import * as signalGuest from './signal-guest.mjs';
import { addObservation, bucketKey, expired, isBucket, isBucketKey } from './signals.mjs';
import { deleteAccount, devices, entries, logout as endSession, Replica, revokeDevice, signIn } from './olymp/client.js';
import { browserStore, remembered } from './olymp/browser.js';
import * as guest from './guest.mjs';

export const session = await remembered.read();
export const replica = session && new Replica(session, browserStore(session));
replica?.start();
remembered.onChange(() => location.reload());
addEventListener('pagehide', () => replica?.close());
addEventListener('pageshow', event => { if (event.persisted) location.reload(); });

const profileLock = (work) => navigator.locks.request('vizint-profile', work);

export async function login(name, password, signup) {
  await profileLock(async () => {
    if (await remembered.read()) throw Error('Already signed in.');
    await remembered.save(await signIn(location.origin, { name, password, signup, device: 'theadoc' }));
  });
  location.reload();
}

export async function logout() {
  await profileLock(async () => {
    await endSession(session);
    replica.close();
    await remembered.clear(session);
  });
  location.reload();
}

export const listDevices = () => devices(session);
export const signOutDevice = id => revokeDevice(session, id);

// Deletes the Olymp account. Records stay on each device but no longer sync.
export async function removeAccount() {
  await profileLock(async () => {
    await deleteAccount(session);
    replica.close();
    await remembered.clear(session);
  });
  location.reload();
}

const progressPrefix = view => 'vizint/progress/' + JSON.stringify(view) + '/';

export async function saveProgress(entry) {
  return profileLock(async () => {
    if ((await remembered.read())?.token !== session?.token) throw Error('The active profile changed.');
    if (!replica) return guest.saveProgress(entry);
    const key = progressPrefix(entry.view) + entry.id;
    await replica.writeBatch(groups => groups.some(group => group.key === key)
      ? [] : [{ key, value: entry }]);
  });
}

export async function readProgress(view) {
  if (!replica) return guest.readProgress(view);
  return entries(await replica.records()).filter(group => group.key.startsWith(progressPrefix(view)))
    .flatMap(group => group.versions.filter(version => !version.deleted).map(version => version.value));
}

// A bucket edited on two devices at once keeps both versions until the next
// write; the one with more observations wins. Signals are hints, so the loss
// of the other is acceptable.
function latestBuckets(groups) {
  const buckets = new Map();
  for (const group of groups) {
    if (!isBucketKey(group.key)) continue;
    const values = group.versions.filter(version => !version.deleted && isBucket(version.value)).map(version => version.value);
    if (values.length) buckets.set(group.key, values.reduce((a, b) => (b.count > a.count ? b : a)));
  }
  return buckets;
}

export async function readSignals() {
  if (!replica) return signalGuest.readSignals();
  return [...latestBuckets(entries(await replica.records())).values()];
}

// Adds an observation from the view `source` to the day's buckets and drops
// buckets past their keeping time.
export async function saveSignals(source, observed, at) {
  return profileLock(async () => {
    if ((await remembered.read())?.token !== session?.token) throw Error('The active profile changed.');
    if (!replica) return signalGuest.saveSignals(source, observed, at);
    await replica.writeBatch(groups => {
      const current = latestBuckets(groups);
      const changes = [...current].filter(([, bucket]) => expired(bucket, at))
        .map(([key]) => ({ key, value: null, deleted: true }));
      for (const bucket of addObservation(key => current.get(key), source, observed, at)) {
        changes.push({ key: bucketKey(bucket), value: bucket });
      }
      return changes;
    });
  });
}

export async function clearSignals() {
  return profileLock(async () => {
    if (!replica) return signalGuest.clearSignals();
    await replica.writeBatch(groups => [...latestBuckets(groups).keys()].map(key => ({ key, value: null, deleted: true })));
  });
}
