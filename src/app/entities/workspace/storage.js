// The app's way to its host (src/hosts/README.md): record calls go to the
// host's records(), which runs entities/records on the Olymp replica; the few
// native calls go to the desktop bridge when there is one, and to browser
// equivalents otherwise. `theadoc-host/*` names the host's modules at the
// site root; the app's build leaves them for the browser to load.
import * as host from 'theadoc-host/storage';
import { capabilities } from 'theadoc-host/capabilities';

const bridge = globalThis.gestalter;

// Another device's changes reach the pages as one event, as on desktop.
host.replica?.addEventListener('change', () => window.dispatchEvent(new Event('replica-change')));

const decoder = new TextDecoder('utf-8', { fatal: true });

/** The direct files of a folder the learner picks, read as the desktop backend's inbox.py did. */
function pickFolder() {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', webkitdirectory: true, multiple: true });
    input.addEventListener('cancel', () => resolve(null));
    input.addEventListener('change', async () => {
      const files = [], skipped = [];
      const direct = [...input.files].filter(file => file.webkitRelativePath.split('/').length === 2)
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      for (const file of direct) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        let text;
        try {
          text = decoder.decode(bytes).replace(/^﻿/u, '');
        } catch {
          skipped.push({ name: file.name, reason: 'Content is not UTF-8.' });
          continue;
        }
        if (/[\p{Cc}--[\t\n\r\f]]/v.test(text)) skipped.push({ name: file.name, reason: 'Contains binary control characters.' });
        else if (!text.trim()) skipped.push({ name: file.name, reason: 'Empty text.' });
        else {
          const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
          files.push({ name: file.name, text, digest: Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('') });
        }
      }
      resolve({ files, skipped });
    });
    input.click();
  });
}

function download(text) {
  const link = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([text], { type: 'application/x-bibtex' })), download: 'sources.bib',
  });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  return true;
}

const native = {
  pickInboxFolder: () => (bridge ? bridge.call('pickInboxFolder') : pickFolder()),
  saveBibtexFile: text => (bridge ? bridge.call('saveBibtexFile', text) : download(text)),
  openUrl: url => (bridge ? bridge.call('openUrl', url) : void window.open(url, '_blank', 'noopener')),
};

/** A record call, or one of the native calls above. */
export const call = (method, ...args) => (Object.hasOwn(native, method) ? native[method](...args) : host.records(method, ...args));
/** A write to a note the editor last saw as `observed` (Olymp head ids); the store re-checks on write. */
export const edit = (observed, method, ...args) => call(method, ...args);

/** The signed-in account, as the Account page uses it. Mirroring needs local files (desktop). */
export const account = Promise.resolve({
  session: host.session,
  status: async () => (host.replica ? host.replica.syncStatus() : 'Local workspace'),
  devices: () => host.listDevices(),
  revokeDevice: id => host.signOutDevice(id),
  deleteAccount: () => host.removeAccount(),
  login: (name, password, signup) => host.login(name, password, signup),
  logout: () => host.logout(),
  mirror: capabilities.fs ? host.mirror : undefined,
});

export { capabilities };
