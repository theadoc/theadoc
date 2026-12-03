import * as tagGuest from './tag-guest.mjs';
import { compareSamples, expiredTag, isTagKey, tagKey } from './tags.mjs';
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

export async function readTags() {
  if (!replica) return tagGuest.readTags();
  return entries(await replica.records()).filter(group => isTagKey(group.key))
    .flatMap(group => group.versions.filter(version => !version.deleted).map(version => version.value));
}

export async function saveTags(samples, now) {
  return profileLock(async () => {
    if ((await remembered.read())?.token !== session?.token) throw Error('The active profile changed.');
    if (!replica) return tagGuest.saveTags(samples, now);
    await replica.writeBatch(groups => {
      const changes = new Map(samples.map(sample => [tagKey(sample), { key: tagKey(sample), value: sample }]));
      for (const group of groups) {
        if (!isTagKey(group.key)) continue;
        const latest = group.versions.filter(version => !version.deleted)
          .map(version => version.value).sort(compareSamples)[0];
        if (!latest) continue;
        const incoming = changes.get(group.key);
        if (incoming && compareSamples(incoming.value, latest) >= 0) changes.delete(group.key);
        if (!incoming && expiredTag(latest, now)) {
          changes.set(group.key, { key: group.key, value: null, deleted: true });
        }
      }
      return [...changes.values()];
    });
  });
}
