// Where the desktop host reaches Olymp, and what it brings along from the
// desktop app's earlier releases. theadoc-desktop's shell serves the app on
// its own scheme, proxies HTTP under /v1 to the Olymp service, and answers
// `window.gestalter.call` from its Python backend. See src/hosts/README.md.
const bridge = globalThis.gestalter;

/** The Olymp service; sessions are stored under it and the relay is reached there directly. */
export const origin = await bridge.serviceOrigin();
/** HTTP goes through the shell's /v1 proxy, so the SDK's calls stay relative. */
export const http = '';
export const device = 'theadoc-desktop';

const decode = text => Uint8Array.from(atob(text), char => char.charCodeAt(0));
const encode = bytes => btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
const imported = 'theadoc-desktop-imported';

/**
 * Earlier releases kept the replica (manifest and encrypted chunks) and the
 * signed-out workspace in SQLite. Copy them into the app's stores once:
 * an account's replica state where this profile has none yet, chunks first;
 * the signed-out workspace's records and images into the local profile.
 */
export async function prepare({ session, profile, browserStore, recordKey }) {
  if (session) {
    const store = browserStore(session);
    if (await store.state()) return;
    const scope = JSON.stringify([session.origin, session.account.id]);
    const state = await bridge.call('account', scope, 'state', []);
    if (!state) return;
    const ids = new Set(state.base.heads.flatMap(head => head.files.flat()));
    for (const id of ids) {
      const data = await bridge.call('account', scope, 'chunk', [id]);
      if (data) await store.saveChunk(id, decode(data));
    }
    const { academicProjection: _, learningProjection: __, ...kept } = state;
    await store.save(kept);
    return;
  }
  if (localStorage.getItem(imported)) return;
  const { records, images } = await bridge.call('exportLocal');
  await profile.writeBatch(groups => {
    const known = new Set(groups.map(group => group.key));
    return records.filter(value => !known.has(recordKey(value))).map(value => ({
      key: recordKey(value), value,
      attachments: imageRefs(value).filter(ref => images[ref.id]).map(ref => decode(images[ref.id].data)),
    })).map(change => {
      // A record whose image bytes are missing keeps no image references it cannot back.
      const refs = imageRefs(change.value);
      if (refs.every(ref => images[ref.id])) return change;
      const missing = new Set(refs.filter(ref => !images[ref.id]).map(ref => ref.id));
      return { ...change, value: dropRefs(change.value, missing) };
    });
  });
  localStorage.setItem(imported, '1');
}

// theadoc-core "Record files", as src/app/entities/records/record-files.mjs.
const isRef = value => !!value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === 2 && 'id' in value && 'mediaType' in value;
function imageRefs(record) {
  const refs = [];
  for (const key of Object.keys(record).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (key === 'data') continue;
    if (isRef(record[key])) refs.push(record[key]);
    else if (Array.isArray(record[key])) refs.push(...record[key].filter(isRef));
  }
  return refs;
}
function dropRefs(record, missing) {
  return Object.fromEntries(Object.entries(record).flatMap(([key, value]) => {
    if (isRef(value) && missing.has(value.id)) return [];
    if (Array.isArray(value)) return [[key, value.filter(item => !(isRef(item) && missing.has(item.id)))]];
    return [[key, value]];
  }));
}

/**
 * The plain-file copy: the whole base mirrored to a folder of JSON files and
 * back (theadoc-core doc/folder.md). Planning and file writes happen in the
 * Python backend; each pass plans inside writeBatch, so the plan and the
 * Olymp writes see one snapshot. Ported from theadoc-desktop's olymp.js.
 */
export function mirror(replica, session) {
  if (!session) return undefined;
  const scope = JSON.stringify([session.origin, session.account.id]);
  const sql = (method, ...args) => bridge.call('account', scope, method, args);
  let state = { folder: null, status: 'Off', paused: 0, refused: [], conflicts: 0 };
  const listeners = new Set();
  let queue = Promise.resolve();
  let timer;
  const update = patch => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener(state);
  };

  async function pass(mode) {
    if (!state.folder) return;
    let plan;
    const ids = await replica.writeBatch(async groups => {
      plan = await sql('mirrorPlan', groups, mode);
      return plan.paused ? [] : plan.olymp.map(({ key, value, deleted, observed, files }) =>
        ({ key, value, deleted, observed, files: files ?? [] }));
    });
    const shown = { refused: plan.refused, conflicts: plan.conflicts };
    if (plan.paused) {
      update({ ...shown, paused: plan.paused, status: `Paused: ${plan.paused} records would be deleted` });
      return;
    }
    const attachments = {};
    for (const { path, files } of plan.attachments) {
      attachments[path] = await Promise.all(files.map(async file => encode(await replica.attachment(file))));
    }
    await sql('mirrorApply', ids, attachments);
    update({ ...shown, paused: 0, status: 'In step · ' + new Date().toLocaleTimeString() });
  }

  function schedule(mode = 'normal') {
    if (!state.folder) return queue;
    clearTimeout(timer);
    const run = () => { queue = queue.then(() => pass(mode)).catch(error => update({ status: 'Stopped: ' + error.message })); };
    if (mode === 'normal') timer = setTimeout(run, 1500);
    else run();
    return queue;
  }

  async function watch(folder) {
    update({ folder, status: folder ? 'Waiting' : 'Off', paused: 0, refused: [], conflicts: 0 });
    await bridge.call('watchMirror', folder);
    schedule();
  }

  replica.addEventListener('change', () => schedule());
  // The replica announces only other devices' changes; this device's writes schedule a pass too.
  // A pass's own writes schedule one more, which finds nothing to do.
  const write = replica.writeBatch.bind(replica);
  replica.writeBatch = async prepare => {
    const ids = await write(prepare);
    if (ids.length) schedule();
    return ids;
  };
  bridge.onMirrorChange?.(() => schedule());
  setInterval(() => schedule(), 60_000);
  void sql('mirrorFolder').then(folder => folder && watch(folder));

  return {
    mirrorState: () => state,
    onMirror(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    pickMirrorFolder: () => bridge.call('pickMirrorFolder'),
    async setMirrorFolder(folder) {
      await sql('setMirrorFolder', folder);
      await watch(folder);
    },
    // After a pause: 'apply' carries out the deletions, 'restore' puts the records back.
    resolveMirror: mode => schedule(mode),
  };
}
