// Runs a store call (store.mjs) against an Olymp replica: a read on the
// current records, a write as one batch planned inside the replica's lock.
// Hosts pass the SDK's `entries` and `recordKey`, so this module loads in
// browsers and Node alike. Desktop's renderer did the same with Python
// planning the changes (theadoc-desktop src/entities/workspace/olymp.js).
import { READS, WRITES, createStore } from './store.mjs';
import { imageReferences } from './record-files.mjs';

/** The live version a page shows of a record group: the first one not deleted. */
const live = group => group?.versions.find(version => !version.deleted && version.value);

/** The replica's live records, newest first, as createStore takes them. */
function heads(groups) {
  return groups.map(live).filter(Boolean).map(({ value, files }) => ({ value, files })).reverse();
}

/**
 * The Olymp writes for a store's changes. A kept image keeps its file; Olymp
 * appends new files after kept ones, so once one image is uploaded, every
 * later one is uploaded again too.
 */
async function olympChanges(store, groups, recordKey) {
  const byKey = new Map(groups.map(group => [group.key, group]));
  const writes = [];
  for (const { key: storeKey, value } of store.changes) {
    const [kind, id] = JSON.parse(storeKey);
    const key = recordKey({ kind, id });
    const group = byKey.get(key);
    if (group && group.versions.filter(version => !version.deleted).length > 1) {
      throw new Error('This record has conflicting versions. Resolve them before editing.');
    }
    if (value === null) {
      writes.push({ key, value: null, deleted: true, files: [] });
      continue;
    }
    const prior = live(group);
    const priorRefs = imageReferences(prior?.value);
    const files = [], attachments = [];
    for (const ref of imageReferences(value)) {
      const index = priorRefs.findIndex(old => old.id === ref.id);
      if (!attachments.length && index !== -1 && prior.files[index]) {
        files.push(prior.files[index]);
        continue;
      }
      const bytes = await store.imageBytes(ref.id);
      if (!bytes) throw new Error(`The bytes of image ${ref.id} are missing.`);
      attachments.push(bytes);
    }
    writes.push({ key, value, files, attachments });
  }
  return writes;
}

/**
 * @param {{ records(): Promise<any[]>, writeBatch(prepare: (groups: any[]) => Promise<any[]>): Promise<string[]>, attachment(file: string[]): Promise<Uint8Array> }} replica
 * @param {{ entries: (heads: any[]) => any[], recordKey: (record: { kind: string, id: string }) => string }} sdk
 * @param {string} method a READS or WRITES name
 * @param {unknown[]} args
 */
export async function callRecords(replica, sdk, method, args, { uuid, now } = {}) {
  const io = { attachment: file => replica.attachment(file), uuid, now };
  if (READS.includes(method)) {
    const store = createStore(heads(sdk.entries(await replica.records())), io);
    return store[method](...args);
  }
  if (!WRITES.includes(method)) throw new Error(`Unknown records call ${method}`);
  let result;
  await replica.writeBatch(async groups => {
    const store = createStore(heads(groups), io);
    result = await store[method](...args);
    return olympChanges(store, groups, sdk.recordKey);
  });
  return result;
}
