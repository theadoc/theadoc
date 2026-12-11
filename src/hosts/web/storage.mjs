import { isLearningEvent } from './signals.mjs';
import { adoptLocal, deleteAccount, devices, entries, logout as endSession, recordKey, Replica, revokeDevice, signIn } from './olymp/client.js';
import { browserStore, createLocal, remembered, resumeLocal } from './olymp/browser.js';
import { callRecords } from './records-calls.mjs';
import * as service from './service.mjs';
import * as eventsGuest from './events-guest.mjs';
import * as cardsGuest from './cards-guest.mjs';
import * as notesGuest from './notes-guest.mjs';
import * as openedGuest from './opened-guest.mjs';
import { noteRecords } from './records.mjs';

export const session = await remembered.read();
export const replica = session && new Replica(session, browserStore(session));
// Synced records must survive storage pressure until they reach another device.
if (session) navigator.storage?.persist?.().catch(() => {});
remembered.onChange(() => location.reload());
addEventListener('pagehide', () => replica?.close());
addEventListener('pageshow', event => { if (event.persisted) location.reload(); });

// Signed out, the learner's records (notes, cards, learning events, …) live in
// a local Olymp profile on this device. Signing in adopts them into the account.
const localKey = 'theadoc-local-profile';
async function localSession(destination) {
  const id = localStorage.getItem(localKey);
  if (id) {
    try {
      return await resumeLocal(id, destination);
    } catch {
      if (destination) return undefined;
    }
  }
  if (destination) return undefined;
  const created = await createLocal();
  localStorage.setItem(localKey, created.account.id);
  return created;
}

/** Where this profile's records live: the account's replica, or the local profile's when signed out. */
export const profile = replica ?? await (async () => {
  const local = await localSession();
  return new Replica(local, browserStore(local));
})();

// Before the local profile, signed-out records lived in per-kind guest stores
// (events, opened views, notes, cards). Copy them into the profile once, so
// they show in the app and go along when the learner signs in; the old stores stay.
const guestsMoved = 'theadoc-guest-records-moved';
if (!session && !localStorage.getItem(guestsMoved)) {
  try {
    await moveGuestRecords();
    localStorage.setItem(guestsMoved, '1');
  } catch (error) {
    console.warn('Could not move guest records into the local profile.', error);
  }
}

async function moveGuestRecords() {
  const [events, opened, notes, cards] = await Promise.all([eventsGuest.readEvents(), openedGuest.readOpened(),
    notesGuest.listNotes(), cardsGuest.listCards()]);
  const changes = [...events, ...cards].map(value => ({ key: recordKey(value), value }));
  for (const { view, at } of opened) changes.push({ key: 'theadoc/opened/v1/' + JSON.stringify(view), value: { view, at } });
  for (const { note, artifact, thumbnail } of notes) {
    changes.push({ key: recordKey(note), value: note });
    if (!artifact) continue;
    const { thumbnail: ref, ...rest } = artifact;
    changes.push(ref && thumbnail
      ? { key: recordKey(artifact), value: artifact, attachments: [new Uint8Array(await thumbnail.arrayBuffer())] }
      : { key: recordKey(artifact), value: rest });
  }
  if (!changes.length) return;
  await profile.writeBatch(groups => {
    const known = new Set(groups.map(group => group.key));
    return changes.filter(change => !known.has(change.key) && (known.add(change.key), true));
  });
}

// The host may bring in records first (desktop: from its earlier SQLite store); then sync starts.
await service.prepare({ session, profile, browserStore, recordKey });
replica?.start();
export const mirror = service.mirror?.(profile, session);

/**
 * One of the app's record calls (src/app/entities/records/store.mjs: READS and WRITES),
 * on the account's replica, or the local profile when signed out.
 * @param {string} method @param {...unknown} args
 */
export const records = (method, ...args) => callRecords(profile, { entries, recordKey }, method, args);

const live = group => group?.versions.filter(version => !version.deleted && version.value) ?? [];

const profileLock = (work) => navigator.locks.request('vizint-profile', work);

export async function login(name, password, signup) {
  await profileLock(async () => {
    if (await remembered.read()) throw Error('Already signed in.');
    const signedIn = { ...await signIn(service.http, { name, password, signup, device: service.device ?? 'theadoc' }), origin: service.origin };
    // The host's earlier copy of this account (desktop: SQLite) comes first; the local profile joins it.
    await service.prepare({ session: signedIn, profile, browserStore, recordKey });
    const local = localStorage.getItem(localKey) && await localSession(signedIn);
    if (local) {
      await adoptLocal({ session: local, store: browserStore(local) }, signedIn, browserStore(signedIn));
      localStorage.removeItem(localKey);
    }
    await remembered.save(signedIn);
  });
  location.reload();
}

export async function logout() {
  await profileLock(async () => {
    await endSession(http());
    replica.close();
    await remembered.clear(session);
  });
  location.reload();
}

// HTTP calls go where the host routes them; the session keeps its own origin.
const http = () => ({ ...session, origin: service.http });
export const listDevices = () => devices(http());
export const signOutDevice = id => revokeDevice(http(), id);

// Deletes the Olymp account. Records stay on each device but no longer sync.
export async function removeAccount() {
  await profileLock(async () => {
    await deleteAccount(http());
    replica.close();
    await remembered.clear(session);
  });
  location.reload();
}

// Learning events (theadoc-core learningEvent), the learner's whole learning
// history: written once, never changed, shared with the other apps.

/** @param {import('./signals.mjs').LearningEvent} event */
export async function saveEvent(event) {
  return profileLock(async () => {
    if ((await remembered.read())?.token !== session?.token) throw Error('The active profile changed.');
    const key = recordKey(event);
    await profile.writeBatch(groups => groups.some(group => group.key === key) ? [] : [{ key, value: event }]);
  });
}

/** @returns {Promise<import('./signals.mjs').LearningEvent[]>} */
export async function readEvents() {
  return entries(await profile.records()).flatMap(group => live(group).slice(0, 1))
    .map(version => version.value).filter(isLearningEvent);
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
  const opened = [...latestOpened(entries(await profile.records())).values()];
  return opened.sort((a, b) => b.at - a.at);
}

export async function markOpened(view, at) {
  return profileLock(async () => {
    if ((await remembered.read())?.token !== session?.token) throw Error('The active profile changed.');
    await profile.writeBatch(groups => {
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
    await profile.writeBatch(groups => [...latestOpened(groups).keys()].map(key => ({ key, value: null, deleted: true })));
  });
}

// Notes, as theadoc-core gestalts shared with the desktop app. A
// note written in a view relates to an artifact for that view, named
// "theadoc: <title>", which carries the view's URL and its preview as the
// thumbnail. An artifact's first file holds its thumbnail.


/**
 * @param {{ text: string, view: { title: string, url: string, preview?: { bytes: Uint8Array, mediaType: string } } }} input
 */
export async function addNote({ text, view }) {
  const { note, artifact, thumbnail } = noteRecords({ text, view });
  return profileLock(async () => {
    if ((await remembered.read())?.token !== session?.token) throw Error('The active profile changed.');
    await profile.writeBatch(groups => {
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
  const groups = entries(await profile.records());
  const byKey = new Map(groups.map(group => [group.key, group]));
  const thumbnails = new Map();
  async function thumbnailOf(version) {
    const ref = version.value.thumbnail;
    if (!ref || !version.files[0]) return undefined;
    if (!thumbnails.has(ref.id)) {
      thumbnails.set(ref.id, profile.attachment(version.files[0])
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
    await profile.writeBatch(() => [{ key: recordKey({ kind: 'note', id }), value: null, deleted: true }]);
  });
}

/** Tags a synced note `no-queue` (see queue-core.mjs), keeping everything else and its files. */
export async function skipQueue(id) {
  return profileLock(async () => {
    if ((await remembered.read())?.token !== session?.token) throw Error('The active profile changed.');
    await profile.writeBatch(groups => {
      const key = recordKey({ kind: 'note', id });
      const versions = live(groups.find(group => group.key === key));
      if (versions.length !== 1) throw Error('This note has conflicting versions.');
      const [{ value, files }] = versions;
      if (value.tags?.includes('no-queue')) return [];
      return [{ key, files, value: { ...value, tags: [...value.tags ?? [], 'no-queue'] } }];
    });
  });
}

// Cards (theadoc-core card v1), shared with the desktop app and the
// J2 trainer. Reviews are learning events about `card:<id>`, written with
// saveEvent; see records.mjs and theadoc/srs/cards.

/** @returns {Promise<any[]>} */
export async function listCards() {
  return entries(await profile.records()).flatMap(group => live(group).slice(0, 1))
    .map(version => version.value).filter(value => value.kind === 'card' && typeof value.id === 'string');
}

/** Stores a card built by cardRecord, new or edited. */
export async function saveCard(card) {
  return profileLock(async () => {
    if ((await remembered.read())?.token !== session?.token) throw Error('The active profile changed.');
    // This app edits only a card's text, so its image files (theadoc-core
    // "Record files") stay as they are.
    await profile.writeBatch(groups => {
      const key = recordKey(card);
      const versions = live(groups.find(group => group.key === key));
      if (versions.length > 1) throw Error('This card has conflicting versions.');
      return [{ key, value: card, files: versions[0]?.files ?? [] }];
    });
  });
}

export async function deleteCard(id) {
  return profileLock(async () => {
    if ((await remembered.read())?.token !== session?.token) throw Error('The active profile changed.');
    await profile.writeBatch(() => [{ key: recordKey({ kind: 'card', id }), value: null, deleted: true }]);
  });
}
