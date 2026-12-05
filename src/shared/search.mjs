import { findMatches, loadIndex } from './search-core.mjs';

const form = document.querySelector('#learning-search');
const query = form.elements.namedItem('q');
const results = document.querySelector('#search-results');
const status = document.querySelector('#search-status');
const browse = document.querySelector('#search-browse');
const parameters = new URLSearchParams(location.search);
let selectedTag = parameters.get('tag')?.trim() ?? '';
let searchVersion = 0;

function renderItem({ label, path, preview }) {
  const item = document.createElement('li');
  item.className = 'flex items-center gap-3 rounded-lg border border-base-300 bg-base-100 p-3';
  if (preview) {
    const image = document.createElement('img');
    image.className = 'w-20 h-auto shrink-0 rounded-md border border-base-300 bg-base-200 object-cover';
    Object.assign(image, { src: '../' + preview, width: 768, height: 464, alt: '', loading: 'lazy', decoding: 'async' });
    item.append(image);
  }
  const link = document.createElement('a');
  link.className = 'link  link-primary font-medium';
  link.href = '../' + path;
  link.textContent = label;
  item.append(link);
  return item;
}

async function search() {
  const version = ++searchVersion;
  const text = query.value.trim();
  browse.hidden = Boolean(text || selectedTag);
  results.replaceChildren();
  status.textContent = '';
  if (!text && !selectedTag) return;

  try {
    const index = await loadIndex('./search-index.json');
    if (version !== searchVersion) return;
    const matches = findMatches(index, text, selectedTag);
    results.replaceChildren(...matches.map(renderItem));
    status.textContent = matches.length
      ? matches.length + (matches.length === 1 ? ' result' : ' results')
      : 'No matching learning material.';
  } catch {
    if (version === searchVersion) {
      status.textContent = 'Search is temporarily unavailable. Try again.';
      browse.hidden = false;
    }
  }
}

if (parameters.has('q')) query.value = parameters.get('q');
form.addEventListener('submit', (event) => {
  event.preventDefault();
  const url = new URL(location.href);
  selectedTag = '';
  url.searchParams.delete('tag');
  if (query.value.trim()) url.searchParams.set('q', query.value.trim());
  else url.searchParams.delete('q');
  url.searchParams.delete('kind');
  history.replaceState(null, '', url);
  void search();
});
void search();
