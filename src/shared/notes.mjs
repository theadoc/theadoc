// The learner's notes: those written in a view, and those from the desktop and
// mobile apps when signed in. A note linked to a view shows its thumbnail and
// opens it. See storage.mjs.
import { deleteNote, listNotes, session } from './storage.mjs';

const status = document.querySelector('#notes-status');
const list = document.querySelector('#notes-list');

/** @param {string} tag @param {Record<string, string>} attributes @param {string} [text] */
function element(tag, attributes = {}, text) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

const safeUrl = url => typeof url === 'string' && /^https?:\/\//u.test(url) ? url : undefined;

function row({ note, artifact, thumbnail }) {
  const item = element('li', { class: 'flex gap-4 rounded-box border border-base-300 bg-base-100 p-4' });
  const url = safeUrl(artifact?.primaryUrl);
  if (thumbnail) {
    const image = element('img', { src: URL.createObjectURL(thumbnail), alt: '', width: '128', height: '77',
      class: 'aspect-[768/464] w-32 shrink-0 self-start rounded border border-base-300 bg-base-200 object-cover' });
    item.append(url ? wrap(url, image) : image);
  }
  const body = element('div', { class: 'grid min-w-0 flex-1 gap-1' });
  if (note.title?.trim()) body.append(element('h2', { class: 'font-semibold' }, note.title));
  if (note.text?.trim()) body.append(element('p', { class: 'whitespace-pre-wrap wrap-anywhere' }, note.text));
  if (artifact) {
    body.append(url
      ? element('a', { class: 'link link-primary text-sm', href: url }, artifact.name)
      : element('span', { class: 'text-sm text-base-content/75' }, artifact.name));
  }
  const remove = element('button', { class: 'btn btn-ghost btn-sm self-start text-error', type: 'button' }, 'Delete');
  remove.addEventListener('click', async () => {
    if (!confirm('Delete this note?')) return;
    try {
      await deleteNote(note.id);
      item.remove();
      if (!list.children.length) status.textContent = 'No notes yet.';
    } catch {
      status.textContent = 'Could not delete the note.';
    }
  });
  item.append(body, remove);
  return item;
}

function wrap(url, image) {
  const link = element('a', { href: url, tabindex: '-1', 'aria-hidden': 'true', class: 'shrink-0 self-start' });
  link.append(image);
  return link;
}

async function show() {
  let notes;
  try {
    notes = await listNotes();
  } catch {
    status.textContent = 'Could not read your notes.';
    return;
  }
  const where = session ? 'They sync to your account.' : 'They are kept on this device. Sign in to sync them.';
  status.textContent = notes.length ? where : `No notes yet. Add one from the menu of any activity. ${where}`;
  list.replaceChildren(...notes.map(row));
}

void show();
