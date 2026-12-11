// The learner's flashcards (theadoc-core card v1): list, write, edit, delete
// and practise them. Cards and reviews sync with the desktop and mobile apps
// and the J2 trainer when signed in. Markdown shows as written.
// See storage.mjs, records.mjs and src/lib/srs/cards.mjs.
import { deleteCard, listCards, readEvents, saveCard, saveEvent, session } from './storage.mjs';
import { cardRecord, parseTags, reviewEvent, sideText } from './records.mjs';
import { queue, schedule } from './srs-cards.mjs';

const $ = id => document.getElementById(`cards-${id}`);
const status = $('status');
const deck = $('deck');
const form = $('form');
const list = $('list');
const practice = $('practice');

let cards = [];
let events = [];
let editing; // the card being edited; undefined for a new one
let current; // the card being practised

/** @param {string} tag @param {Record<string, string>} attributes @param {string} [text] */
function element(tag, attributes = {}, text) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

const schedules = () => schedule(events, new Set(cards.map(card => card.id)));
const pending = () => queue(cards, schedules(), new Date(), deck.value || undefined);

function render() {
  const tags = [...new Set(cards.flatMap(card => card.tags ?? []))].sort((a, b) => a.localeCompare(b));
  const chosen = tags.includes(deck.value) ? deck.value : '';
  deck.replaceChildren(element('option', { value: '' }, 'All cards'), ...tags.map(tag => element('option', { value: tag }, tag)));
  deck.value = chosen;

  const { due, fresh } = pending();
  $('counts').textContent = `${due.length} due · ${fresh.length} new`;
  $('practise').disabled = !due.length && !fresh.length;

  const where = session ? 'They sync to your account.' : 'They are kept on this device. Sign in to sync them.';
  status.textContent = cards.length ? where : `No cards yet. ${where}`;
  const shown = cards.filter(card => !chosen || card.tags?.includes(chosen))
    .sort((a, b) => sideText(a, 'front').localeCompare(sideText(b, 'front')));
  list.replaceChildren(...shown.map(row));
}

function row(card) {
  const item = element('li', { class: 'flex gap-4 rounded-box border border-base-300 bg-base-100 p-4' });
  const body = element('div', { class: 'grid min-w-0 flex-1 gap-1' });
  body.append(element('p', { class: 'whitespace-pre-wrap wrap-anywhere font-semibold' }, sideText(card, 'front')),
    element('p', { class: 'whitespace-pre-wrap wrap-anywhere text-base-content/75' }, sideText(card, 'back')));
  const meta = [...(card.tags ?? []), ...(card.suspended ? ['suspended'] : [])];
  if (meta.length) body.append(element('p', { class: 'text-sm text-base-content/60' }, meta.join(' · ')));
  const edit = element('button', { class: 'btn btn-ghost btn-sm', type: 'button' }, 'Edit');
  edit.addEventListener('click', () => openForm(card));
  const remove = element('button', { class: 'btn btn-ghost btn-sm text-error', type: 'button' }, 'Delete');
  remove.addEventListener('click', async () => {
    if (!confirm('Delete this card? Its review history is kept but no longer used.')) return;
    try {
      await deleteCard(card.id);
      cards = cards.filter(other => other.id !== card.id);
      render();
    } catch {
      status.textContent = 'Could not delete the card.';
    }
  });
  const actions = element('div', { class: 'flex shrink-0 flex-col items-end gap-1 self-start' });
  actions.append(edit, remove);
  item.append(body, actions);
  return item;
}

function openForm(card) {
  editing = card;
  form.front.value = card?.front ?? '';
  form.back.value = card?.back ?? '';
  form.front.required = !card?.frontImage;
  form.back.required = !card?.backImage;
  form.tags.value = (card?.tags ?? (deck.value ? [deck.value] : [])).join(', ');
  form.suspended.checked = Boolean(card?.suspended);
  form.hidden = false;
  form.front.focus();
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  let card;
  try {
    card = cardRecord({ front: form.front.value, back: form.back.value,
      tags: parseTags(form.tags.value), suspended: form.suspended.checked }, editing);
  } catch (error) {
    status.textContent = error.message;
    return;
  }
  try {
    await saveCard(card);
  } catch {
    status.textContent = 'Could not save the card.';
    return;
  }
  cards = [...cards.filter(other => other.id !== card.id), card];
  form.hidden = true;
  render();
});
$('cancel').addEventListener('click', () => { form.hidden = true; });
$('new').addEventListener('click', () => openForm(undefined));
deck.addEventListener('change', render);

// Practice: one card at a time, due ones first, then new ones.
function next() {
  const { due, fresh } = pending();
  current = due[0] ?? fresh[0];
  if (!current) {
    stop();
    status.textContent = 'All done for now.';
    return;
  }
  $('front').textContent = sideText(current, 'front');
  $('back').textContent = sideText(current, 'back');
  $('back').hidden = true;
  $('grades').hidden = true;
  $('show').hidden = false;
  $('show').focus();
}

function reveal() {
  if (!current || !$('back').hidden) return;
  $('back').hidden = false;
  $('show').hidden = true;
  $('grades').hidden = false;
  $('grades').querySelector('[data-score="1"]').focus();
}

async function grade(score) {
  if (!current || $('back').hidden) return;
  const event = reviewEvent(current.id, score, Date.now());
  current = undefined;
  try {
    await saveEvent(event);
  } catch {
    status.textContent = 'Could not save the review.';
    stop();
    return;
  }
  events.push(event);
  render();
  next();
}

function stop() {
  current = undefined;
  practice.hidden = true;
  render();
}

$('practise').addEventListener('click', () => {
  form.hidden = true;
  practice.hidden = false;
  next();
});
$('show').addEventListener('click', reveal);
$('stop').addEventListener('click', stop);
for (const button of $('grades').querySelectorAll('[data-score]')) {
  button.addEventListener('click', () => grade(Number(button.dataset.score)));
}
addEventListener('keydown', event => {
  if (practice.hidden || event.target.closest?.('input, textarea, select') || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === ' ' && !$('back').hidden) return;
  if (event.key === ' ') {
    event.preventDefault();
    reveal();
  } else if (['1', '2', '3', '4'].includes(event.key)) {
    grade([-2, -1, 1, 2][Number(event.key) - 1]);
  } else if (event.key === 'Escape') {
    stop();
  }
});

try {
  [cards, events] = await Promise.all([listCards(), readEvents()]);
} catch {
  status.textContent = 'Could not read your cards.';
}
$('app').hidden = false;
render();
