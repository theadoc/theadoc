import * as signalGuest from './signal-guest.mjs';
import { addObservation, bucketKey, expired, isBucket, isBucketKey } from './signals.mjs';
import { deleteAccount, devices, entries, logout as endSession, recordKey, Replica, revokeDevice, signIn } from './olymp/client.js';
import { browserStore, remembered } from './olymp/browser.js';
import * as guest from './guest.mjs';
import * as cardsGuest from './cards-guest.mjs';
import * as notesGuest from './notes-guest.mjs';
import * as openedGuest from './opened-guest.mjs';
import { noteRecords } from './records.mjs';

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

// When the learner last opened each view, for the front page's recent row.
// One record per view, overwritten on each open; only the newest are kept.
const openedPrefix = 'theadoc/opened/v1/';
const KEEP_OPENED = 100;

function latestOpened(groups) {
  const opened = new Map();
  for (const group of groups) {
    if (!group.key.startsWith(openedPrefix)) continue;
    for (const version of group.versions) {
      const value = version.value;
      if (version.deleted || typeof value?.view !== 'string' || !Number.isFinite(value.at)) continue;
      if (!(opened.get(group.key)?.at >= value.at)) opened.set(group.key, value);
    }
  }
  return opened;
}

/** @returns {Promise<{ view: string, at: number }[]>} newest first */
export async function readOpened() {
  const opened = replica ? [...latestOpened(entries(await replica.records())).values()] : await openedGuest.readOpened();
  return opened.sort((a, b) => b.at - a.at);
}

export async function markOpened(view, at) {
  return profileLock(async () => {
    if ((await remembered.read())?.token !== session?.token) throw Error('The active profile changed.');
    if (!replica) return openedGuest.markOpened(view, at, KEEP_OPENED);
    await replica.writeBatch(groups => {
      const key = openedPrefix + JSON.stringify(view);
      const stale = [...latestOpened(groups)].filter(([other]) => other !== key)
        .sort(([, a], [, b]) => b.at - a.at).slice(KEEP_OPENED - 1)
        .map(([other]) => ({ key: other, value: null, deleted: true }));
      return [{ key, value: { view, at } }, ...stale];
    });
  });
}

export async function clearOpened() {
  return profileLock(async () => {
    if (!replica) return openedGuest.clearOpened();
    await replica.writeBatch(groups => [...latestOpened(groups).keys()].map(key => ({ key, value: null, deleted: true })));
  });
}

// Notes, as theadoc-core gestalts shared with the desktop and mobile apps. A
// note written in a view relates to an artifact for that view, named
// "theadoc: <title>", which carries the view's URL and its preview as the
// thumbnail. An artifact's first file holds its thumbnail.

const live = group => group?.versions.filter(version => !version.deleted && version.value) ?? [];

/**
 * @param {{ text: string, view: { title: string, url: string, preview?: { bytes: Uint8Array, mediaType: string } } }} input
 */
export async function addNote({ text, view }) {
  const { note, artifact, thumbnail } = noteRecords({ text, view });
  return profileLock(async () => {
    if ((await remembered.read())?.token !== session?.token) throw Error('The active profile changed.');
    if (!replica) {
      const blob = view.preview && new Blob([view.preview.bytes], { type: view.preview.mediaType });
      return notesGuest.addNote(note, thumbnail ? { ...artifact, thumbnail } : artifact, blob, Date.now());
    }
    await replica.writeBatch(groups => {
      const key = recordKey(artifact);
      const versions = live(groups.find(group => group.key === key));
      const changes = [{ key: recordKey(note), value: note }];
      if (!versions.length) {
        changes.push(thumbnail
          ? { key, value: { ...artifact, thumbnail }, attachments: [view.preview.bytes] }
          : { key, value: artifact });
      } else if (versions.length === 1) {
        // Fill in only what the artifact lacks; never change what is there.
        const [{ value, files }] = versions;
        const addThumbnail = thumbnail && !value.thumbnail && !files.length;
        if (addThumbnail || !value.primaryUrl) {
          changes.push({
            key, files,
            value: { ...value, primaryUrl: value.primaryUrl ?? view.url, ...(addThumbnail ? { thumbnail } : {}) },
            attachments: addThumbnail ? [view.preview.bytes] : [],
          });
        }
      }
      return changes;
    });
  });
}

/** Guest notes come newest first; synced notes in no set order. @returns {Promise<{ note: any, artifact?: any, thumbnail?: Blob }[]>} */
export async function listNotes() {
  if (!replica) return notesGuest.listNotes();
  const groups = entries(await replica.records());
  const byKey = new Map(groups.map(group => [group.key, group]));
  const thumbnails = new Map();
  async function thumbnailOf(version) {
    const ref = version.value.thumbnail;
    if (!ref || !version.files[0]) return undefined;
    if (!thumbnails.has(ref.id)) {
      thumbnails.set(ref.id, replica.attachment(version.files[0])
        .then(bytes => new Blob([bytes], { type: ref.mediaType }), () => undefined));
    }
    return thumbnails.get(ref.id);
  }
  const notes = groups.flatMap(group => live(group).slice(0, 1))
    .filter(({ value }) => value.kind === 'note' && typeof value.id === 'string');
  return Promise.all(notes.map(async ({ value: note }) => {
    const ref = note.related?.find(item => item.kind === 'artifact');
    const [version] = ref ? live(byKey.get(recordKey(ref))) : [];
    return { note, artifact: version?.value, thumbnail: version && await thumbnailOf(version) };
  }));
}

export async function deleteNote(id) {
  return profileLock(async () => {
    if ((await remembered.read())?.token !== session?.token) throw Error('The active profile changed.');
    if (!replica) return notesGuest.deleteNote(id);
    await replica.writeBatch(() => [{ key: recordKey({ kind: 'note', id }), value: null, deleted: true }]);
  });
}

// Cards (theadoc-core card v1), shared with the desktop and mobile apps and the
// J2 trainer. Reviews are progress events of the view `cards`, written with
// saveProgress; see records.mjs and theadoc/srs/cards.

/** @returns {Promise<any[]>} */
export async function listCards() {
  if (!replica) return cardsGuest.listCards();
  return entries(await replica.records()).flatMap(group => live(group).slice(0, 1))
    .map(version => version.value).filter(value => value.kind === 'card' && typeof value.id === 'string');
}

/** Stores a card built by cardRecord, new or edited. */
export async function saveCard(card) {
  return profileLock(async () => {
    if ((await remembered.read())?.token !== session?.token) throw Error('The active profile changed.');
    if (!replica) return cardsGuest.saveCard(card);
    await replica.writeBatch(() => [{ key: recordKey(card), value: card }]);
  });
}

export async function deleteCard(id) {
  return profileLock(async () => {
    if ((await remembered.read())?.token !== session?.token) throw Error('The active profile changed.');
    if (!replica) return cardsGuest.deleteCard(id);
    await replica.writeBatch(() => [{ key: recordKey({ kind: 'card', id }), value: null, deleted: true }]);
  });
}
