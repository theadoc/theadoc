import { listDevices, login, logout, removeAccount, session, signOutDevice, replica } from './storage.mjs';

const opener = document.querySelector('#account-open');
const dialog = document.querySelector('#account-dialog');
const title = document.querySelector('#account-title');
const form = document.querySelector('#olymp-account');
const controls = document.querySelector('#account-controls');
const error = document.querySelector('#olymp-error');
const mode = document.querySelector('#account-mode');
const submit = document.querySelector('#account-submit');
const password = form.elements.namedItem('password');
let signup = false;

function setSignup(nextSignup) {
  signup = nextSignup;
  title.textContent = submit.textContent = signup ? 'Create account' : 'Sign in';
  mode.textContent = signup ? 'Back to sign in' : 'Create an account';
  password.autocomplete = signup ? 'new-password' : 'current-password';
  password.value = '';
  error.textContent = '';
}

if (session) {
  document.querySelector('#account-label').textContent = title.textContent = 'Account';
  document.querySelector('#account-guest').remove();
  document.querySelector('#account-member').hidden = false;
  document.querySelector('#account-name').textContent = session.account.name;
  const status = document.querySelector('#olymp-status');
  const list = document.querySelector('#account-devices');
  let online = -1;
  const showDevices = async () => {
    try {
      const rows = await listDevices();
      list.replaceChildren(...rows.map(row => {
        const item = document.createElement('li');
        item.className = 'flex items-center justify-between gap-2';
        const label = document.createElement('span');
        label.className = 'wrap-anywhere';
        label.textContent = row.device + (row.current ? ' (this device)' : row.online ? ' · online' : '');
        item.append(label);
        if (!row.current) {
          const revoke = document.createElement('button');
          revoke.type = 'button';
          revoke.className = 'btn btn-ghost btn-xs';
          revoke.textContent = 'Sign out';
          revoke.setAttribute('aria-label', 'Sign out ' + row.device);
          revoke.addEventListener('click', async () => {
            revoke.disabled = true;
            try { await signOutDevice(row.id); } catch (failure) { error.textContent = failure.message; }
            await showDevices();
          });
          item.append(revoke);
        }
        return item;
      }));
    } catch (failure) {
      error.textContent = failure.message;
    }
  };
  const refresh = () => {
    status.textContent = replica.status;
    const peers = replica.peers().length;
    if (dialog.open && peers !== online) void showDevices();
    online = peers;
  };
  refresh();
  replica.addEventListener('status', refresh);
  opener.addEventListener('click', () => void showDevices());
  document.querySelector('#account-delete').addEventListener('click', async () => {
    if (!confirm(`Delete the account ${session.account.name}? Every device is signed out. Data already on a device stays there but no longer syncs.`)) return;
    controls.disabled = true;
    try {
      await removeAccount();
    } catch (failure) {
      error.textContent = failure.message;
      controls.disabled = false;
    }
  });
} else {
  mode.addEventListener('click', () => {
    setSignup(!signup);
    form.elements.namedItem('name').focus();
  });
  dialog.addEventListener('close', () => form.reset());
}

opener.addEventListener('click', () => {
  if (!controls.disabled) {
    error.textContent = '';
    if (!session) setSignup(false);
  }
  dialog.showModal();
});
opener.disabled = false;

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (controls.disabled) return;
  const data = new FormData(form);
  error.textContent = '';
  controls.disabled = true;
  form.setAttribute('aria-busy', 'true');
  try {
    if (session) await logout();
    else await login(data.get('name'), data.get('password'), signup);
  } catch (failure) {
    error.textContent = failure.message;
    controls.disabled = false;
    form.removeAttribute('aria-busy');
    if (dialog.open && !dialog.contains(document.activeElement)) event.submitter?.focus();
  }
});
