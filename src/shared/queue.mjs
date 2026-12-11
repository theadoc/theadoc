// The queue page: three notes to revisit, sized for a phone. "Next" draws
// others; "Skip queue" tags a synced note `no-queue` so it stops showing.
// See queue-core.mjs and storage.mjs.
import { listNotes, session, skipQueue } from './storage.mjs';
import { pickQueue } from './queue-core.mjs';

const status = document.querySelector('#queue-status');
const list = document.querySelector('#queue-list');
const next = document.querySelector('#queue-next');
const shownKey = 'theadoc-queue-shown';

/** @param {string} tag @param {Record<string, string>} attributes @param {string} [text] */
function element(tag, attributes = {}, text) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

const safeUrl = url => typeof url === 'string' && /^https?:\/\//u.test(url) ? url : undefined;

function card({ note, artifact, thumbnail }) {
  const item = element('li', { class: 'grid gap-3 rounded-box border border-base-300 bg-base-100 p-4' });
  if (thumbnail) {
    item.append(element('img', { src: URL.createObjectURL(thumbnail), alt: '',
      class: 'aspect-[768/464] w-full rounded border border-base-300 bg-base-200 object-cover' }));
  }
  if (note.title?.trim()) item.append(element('h2', { class: 'text-lg font-semibold' }, note.title));
  if (note.text?.trim()) item.append(element('p', { class: 'whitespace-pre-wrap wrap-anywhere' }, note.text));
  const actions = element('div', { class: 'flex flex-wrap items-center gap-2' });
  const url = safeUrl(artifact?.primaryUrl);
  if (url) actions.append(element('a', { class: 'btn btn-sm', href: url }, artifact.name ? `Open ${artifact.name}` : 'Open'));
  if (session) {
    const skip = element('button', { class: 'btn btn-ghost btn-sm ms-auto', type: 'button' }, 'Skip queue');
    skip.addEventListener('click', async () => {
      skip.disabled = true;
      try {
        await skipQueue(note.id);
        item.remove();
        status.textContent = 'Taken out of the queue.';
      } catch {
        skip.disabled = false;
        status.textContent = 'Could not take the note out of the queue.';
      }
    });
    actions.append(skip);
  }
  item.append(actions);
  return item;
}

/** @param {boolean} fresh draw new notes instead of keeping the shown ones */
async function show(fresh) {
  let notes;
  try {
    notes = await listNotes();
  } catch {
    status.textContent = 'Could not read your notes.';
    return;
  }
  const shown = JSON.parse(sessionStorage.getItem(shownKey) ?? '[]');
  const picked = pickQueue(notes.map(entry => ({ ...entry, id: entry.note.id, tags: entry.note.tags })),
    fresh ? { avoid: new Set(shown) } : { keep: shown });
  sessionStorage.setItem(shownKey, JSON.stringify(picked.map(entry => entry.id)));
  status.textContent = picked.length ? '' : 'No notes in the queue yet.';
  list.replaceChildren(...picked.map(card));
  next.hidden = !picked.length;
}

next.addEventListener('click', () => show(true));
void show(false);
