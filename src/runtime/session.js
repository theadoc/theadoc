// A dataset session: the load-and-start cycle every dataset view runs. It
// loads the view's slots, waits for the host's history, lets the view turn the
// packs into its data, and starts the view on that data. Whenever a slot
// changes, it starts over. Only the latest load ever starts the view.

import { DatasetError } from './pack.js';
import { slot } from './datasets.js';
import { historyReady, state } from './view.js';

/**
 * @typedef {import('./pack.js').Pack} Pack
 * @typedef {import('./datasets.js').DatasetSlot} DatasetSlot
 * @typedef {{ get: (key: string) => any, set: (key: string, value: unknown) => void }} ScopedState
 * @typedef {{ state: 'loading' } | { state: 'ready' }
 *   | { state: 'error', error: Error, slot: DatasetSlot, id?: string, retry: () => void }} SessionStatus
 */

/**
 * State kept per dataset, such as how far the learner got in a lesson. A key
 * is stored as `<key>/<scope>`, for example `placement/ita`.
 * @param {string} scope
 * @returns {ScopedState}
 */
export function scopedState(scope) {
  return {
    get: key => state.get(`${key}/${scope}`),
    set: (key, value) => state.set(`${key}/${scope}`, value),
  };
}

/**
 * @template T
 * @param {{
 *   slots: Record<string, 'required' | 'optional'>,
 *   load: (packs: Record<string, Pack | undefined>, signal: AbortSignal) => T | Promise<T>,
 *   start: (data: T, scoped: ScopedState, signal: AbortSignal) => void | Promise<void>,
 *   scope?: (data: T) => string,
 *   onStatus?: (status: SessionStatus) => void,
 * }} options
 * `slots` names the slots to load; an optional slot that fails loads as
 * undefined, so the view can do without it. `load` must not touch the view's
 * state: `start` applies the data in one step, and only for the latest load.
 * `scope` names the per-dataset state, by default the first slot's dataset id.
 * The session loads at once, so create it when the view is ready to start.
 */
export function datasetSession({ slots, load, start, scope, onStatus = () => {} }) {
  const names = Object.keys(slots);
  if (!names.length) throw new Error('A dataset session needs at least one slot');
  const primary = slot(names[0]);
  let controller = new AbortController();

  async function reload() {
    controller.abort();
    const current = controller = new AbortController();
    const { signal } = current;
    /** @type {DatasetSlot} */
    let failed = primary;
    onStatus({ state: 'loading' });
    try {
      const loaded = await Promise.all(names.map(async name => {
        try {
          return await slot(name).load();
        } catch (error) {
          if (slots[name] === 'optional') {
            console.warn(error);
            return undefined;
          }
          failed = slot(name);
          throw error;
        }
      }));
      await historyReady();
      if (signal.aborted) return;
      const data = await load(Object.fromEntries(names.map((name, index) => [name, loaded[index]])), signal);
      if (signal.aborted) return;
      onStatus({ state: 'ready' });
      await start(data, scopedState(scope ? scope(data) : primary.current), signal);
    } catch (error) {
      if (signal.aborted) return;
      // Data that is not reachable here is an expected state, shown by loadProblem.
      if (!(error instanceof DatasetError && error.code === 'needs-file')) console.error(error);
      onStatus({ state: 'error', error: error instanceof Error ? error : new Error(String(error)), slot: failed, retry: () => void reload() });
    }
  }

  for (const name of names) slot(name).onChange(() => void reload());
  void reload();
  return {
    /** Aborted as soon as another load begins, so late work of this one can stop. */
    get signal() { return controller.signal; },
    reload,
  };
}

/**
 * The standard notice for a failed load: what went wrong, a retry button, and,
 * when the data is not reachable here, a way to open the pack file instead.
 * @param {Extract<SessionStatus, { state: 'error' }>} status
 * @param {string} fallback what to say when the failure is not about the data
 */
export function loadProblem({ error, slot: failed, id, retry }, fallback) {
  // Spans, so the notice fits in the paragraph where a view shows its status.
  const root = document.createElement('span');
  root.className = 'theadoc-problem';
  root.setAttribute('role', 'alert');
  const message = document.createElement('span');
  message.textContent = error instanceof DatasetError && error.code === 'needs-file' ? error.message : fallback;
  const again = document.createElement('button');
  again.type = 'button';
  again.textContent = 'Retry';
  again.onclick = retry;
  root.append(message, again);
  if (error instanceof DatasetError && error.code === 'needs-file') {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.vzpk';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      failed.loadFile(file, id).then(() => { if (id) retry(); }).catch(problem => {
        message.textContent = problem instanceof Error ? problem.message : String(problem);
      });
    };
    label.append(`Open the ${failed.option(id).title} file `, input);
    root.append(label);
  }
  return root;
}
