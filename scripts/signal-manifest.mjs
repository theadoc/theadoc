// Validation of the signal declarations in view.yml (`signals`) and
// dataset.yml (`refs`). See doc/signals.md.
import { NAMESPACE } from '../src/shared/signals.mjs';

/**
 * Values at a simple path: `[]` for every element, `*` for every object
 * value, `[0]` for an index, `.key` (or a leading `key`) for a property.
 * @param {unknown} value @param {string} path @returns {unknown[]}
 */
export function valuesAt(value, path) {
  const steps = [...path.matchAll(/\[\]|\[(\d+)\]|\.?\*|\.?([A-Za-z0-9_-]+)/gu)];
  if (steps.map(([step]) => step).join('') !== path) throw new Error(`Invalid ref path ${path}`);
  let current = [value];
  for (const [step, index, key] of steps) {
    current = current.flatMap(item => {
      if (step === '[]') return Array.isArray(item) ? item : [];
      if (step.endsWith('*')) return item && typeof item === 'object' ? Object.values(item) : [];
      if (index !== undefined) return Array.isArray(item) && Number(index) < item.length ? [item[Number(index)]] : [];
      return item && typeof item === 'object' && Object.hasOwn(item, key) ? [/** @type {any} */ (item)[key]] : [];
    });
  }
  return current;
}

const isText = (/** @type {unknown} */ value) => typeof value === 'string' && value.trim().length > 0;

/** Validates a manifest's `signals` field. @param {unknown} signals */
export function validateSignals(signals) {
  if (!signals || typeof signals !== 'object' || Array.isArray(signals)) throw new Error('Expected a signals mapping');
  for (const key of Object.keys(signals)) if (!['emits', 'reads'].includes(key)) throw new Error(`Unknown signals field ${key}`);
  for (const [key, note, extra] of [['emits', 'when', ['values', 'title']], ['reads', 'use', []]]) {
    const list = /** @type {Record<string, unknown>} */ (signals)[key];
    if (list === undefined) continue;
    if (!Array.isArray(list) || !list.length) throw new Error(`Expected a list of signals.${key}`);
    const seen = new Set();
    for (const item of list) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error(`Expected signals.${key} entries to be mappings`);
      for (const field of Object.keys(item)) {
        if (!['ns', note, ...extra].includes(field)) throw new Error(`Unknown signals.${key} field ${field}`);
      }
      if (typeof item.ns !== 'string' || !NAMESPACE.test(item.ns)) throw new Error(`Invalid signal namespace ${item.ns}`);
      if (seen.has(item.ns)) throw new Error(`Duplicate signals.${key} namespace ${item.ns}`);
      seen.add(item.ns);
      if (!isText(item[note])) throw new Error(`Expected a ${note} note for signals.${key} ${item.ns}`);
      if ('values' in item && !isText(item.values)) throw new Error(`Expected a values description for ${item.ns}`);
      if ('title' in item && (!isText(item.title) || item.title.length > 40)) throw new Error(`Expected a short title for ${item.ns}`);
    }
  }
}

/** Validates a dataset manifest's `refs` field. @param {unknown} refs */
export function validateDatasetRefs(refs) {
  if (!Array.isArray(refs) || !refs.length) throw new Error('Expected a list of refs');
  for (const item of refs) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Expected refs entries to be mappings');
    for (const field of Object.keys(item)) if (!['ns', 'file', 'path'].includes(field)) throw new Error(`Unknown refs field ${field}`);
    if (typeof item.ns !== 'string' || !NAMESPACE.test(item.ns)) throw new Error(`Invalid signal namespace ${item.ns}`);
    if (!isText(item.file) || !isText(item.path)) throw new Error(`Expected a file and a path for refs ${item.ns}`);
    valuesAt([], item.path);
  }
}

