import { embedded, historyReady, state } from './view.js';
import { slot } from './datasets.js';
import { loadProblem } from './session.js';

/** @param {HTMLDialogElement} dialog @param {HTMLElement} trigger */
export function activityPanel(dialog, trigger) {
  trigger.addEventListener('click', () => dialog.showModal());
  dialog.querySelector('[data-vizint-close]')?.addEventListener('click', () => dialog.close());
}

/**
 * @param {string} name
 * @param {(mode: string) => void} start
 * @param {(id: string, linked: boolean, restoring: boolean) => boolean | void} [update]
 * @param {() => { slot: import('./datasets.js').DatasetSlot, id: string }[]} [dependencies]
 */
export async function datasetSetup(name, start, update, dependencies) {
  const target = slot(name);
  const dialog = /** @type {HTMLDialogElement} */ (document.querySelector('[data-vizint-setup]'));
  const select = /** @type {HTMLSelectElement} */ (dialog.querySelector('select'));
  const resume = /** @type {HTMLButtonElement} */ (dialog.querySelector('[data-vizint-resume]'));
  const change = /** @type {HTMLButtonElement} */ (dialog.querySelector('[data-vizint-change]'));
  const form = /** @type {HTMLFormElement} */ (dialog.querySelector('form'));
  const cancel = /** @type {HTMLButtonElement} */ (dialog.querySelector('[data-vizint-close]'));
  for (const option of target.options) select.add(new Option(option.title, option.id));
  const status = document.createElement('div');
  status.setAttribute('role', 'status');
  dialog.append(status);
  let active = false;
  let pending = false;
  let revision = 0;
  select.addEventListener('change', () => update?.(select.value, false, false));
  async function apply(mode = '') {
    if (pending || !form.checkValidity()) return;
    const id = select.value;
    const request = ++revision;
    const controls = [...dialog.querySelectorAll('form button, form select, [data-vizint-resume], [data-vizint-change]')];
    const requested = [{ slot: target, id }, ...(dependencies?.() ?? [])];
    let failed = requested[0];
    pending = true;
    for (const control of controls) control.setAttribute('disabled', '');
    status.textContent = 'Loading…';
    try {
      for (const entry of requested) {
        failed = entry;
        await entry.slot.load(entry.id);
        if (request !== revision) return;
      }
      for (const entry of requested.slice(1)) entry.slot.select(entry.id);
      target.select(id);
      state.set('setup-selection', id);
      status.textContent = '';
      if (dialog.open) dialog.close();
      start(mode);
      active = true;
    } catch (problem) {
      if (request !== revision) return;
      if (!dialog.open) dialog.showModal();
      status.replaceChildren(loadProblem({
        state: 'error', error: problem instanceof Error ? problem : new Error(String(problem)),
        slot: failed.slot, id: failed.id, retry: () => { if (request === revision) void apply(mode); },
      }, 'Could not load the selection.'));
    } finally {
      if (request === revision) {
        pending = false;
        for (const control of controls) control.removeAttribute('disabled');
      }
    }
  }
  // The host's sandbox blocks native form submission before the submit event.
  for (const button of form.querySelectorAll('button[type="submit"]')) {
    button.addEventListener('click', event => {
      event.preventDefault();
      void apply(button.getAttribute('value') ?? '');
    });
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    apply(event.submitter?.getAttribute('value') ?? '');
  });
  cancel.onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    revision += 1;
    pending = false;
    status.textContent = '';
    for (const control of dialog.querySelectorAll('form button, form select, [data-vizint-resume], [data-vizint-change]')) {
      control.removeAttribute('disabled');
    }
  });
  dialog.addEventListener('cancel', event => { if (!active) event.preventDefault(); });
  change.onclick = () => {
    form.hidden = false;
    resume.hidden = change.hidden = true;
    if (select.hidden) form.querySelector('button')?.focus();
    else select.focus();
  };
  resume.onclick = () => apply();
  document.querySelector('[data-vizint-open-setup]')?.addEventListener('click', () => {
    select.value = target.current;
    update?.(select.value, false, true);
    form.hidden = false;
    resume.hidden = change.hidden = true;
    cancel.hidden = false;
    dialog.showModal();
  });
  await historyReady();
  const linkSelection = () => {
    const params = new URLSearchParams(location.hash.slice(1));
    return embedded && params.has('_vizintSaved') ? null : params.get(name);
  };
  const linked = linkSelection();
  const saved = state.get('setup-selection') ?? state.get('slot:' + name);
  const valid = (/** @type {unknown} */ id) => target.options.some(option => option.id === id);
  select.value = valid(linked) ? String(linked) : valid(saved) ? String(saved) : target.current;
  const linkCompatible = update?.(select.value, Boolean(linked), true) !== false;
  addEventListener('hashchange', () => {
    if (active || pending) return;
    const next = linkSelection();
    if (!valid(next)) return;
    select.value = String(next);
    if (update?.(select.value, true, true) !== false) void apply();
  });
  if (valid(linked) && linkCompatible && form.checkValidity()) apply();
  else {
    form.hidden = resume.hidden = change.hidden = false;
    if (!linked && valid(saved) && form.checkValidity()) { form.hidden = true; resume.textContent = 'Resume ' + target.option(select.value).title; }
    else resume.hidden = change.hidden = true;
    cancel.hidden = true;
    dialog.showModal();
  }
}
