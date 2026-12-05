// The search field in the site header: a combobox that suggests the best few
// views while typing. Enter on a suggestion opens it; Enter otherwise, or the
// search button, opens the full search page. Without JavaScript the form
// still submits to the search page.
import { findMatches, loadIndex } from './search-core.mjs';

const SHOWN = 3;

const form = /** @type {HTMLFormElement | null} */ (document.querySelector('#site-search'));
if (form) setup(form);

/** @param {HTMLFormElement} form */
function setup(form) {
  const input = /** @type {HTMLInputElement} */ (form.querySelector('[role="combobox"]'));
  const popup = /** @type {HTMLElement} */ (form.querySelector('.site-search-popup'));
  const list = /** @type {HTMLElement} */ (form.querySelector('[role="listbox"]'));
  const note = /** @type {HTMLElement} */ (form.querySelector('.site-search-note'));
  const status = /** @type {HTMLElement} */ (form.querySelector('[role="status"]'));
  const indexURL = new URL(/** @type {string} */ (form.dataset.index), location.href);
  const siteRoot = new URL(/** @type {string} */ (form.dataset.root), location.href);
  const searchPage = new URL(form.getAttribute('action') ?? 'learn/', location.href);

  /** @type {HTMLAnchorElement[]} */
  let options = [];
  let active = -1;
  let version = 0;

  const searchURL = text => {
    const url = new URL(searchPage);
    if (text) url.searchParams.set('q', text);
    return url.href;
  };

  /** @param {string} id @param {string} href @param {string} label @param {string} [preview] */
  function option(id, href, label, preview) {
    const link = document.createElement('a');
    link.id = id;
    link.href = href;
    link.tabIndex = -1;
    link.setAttribute('role', 'option');
    link.setAttribute('aria-selected', 'false');
    link.className = 'site-search-option';
    if (preview) {
      const image = document.createElement('img');
      Object.assign(image, { src: new URL(preview, siteRoot).href, width: 768, height: 464, alt: '', decoding: 'async' });
      link.append(image);
    }
    const text = document.createElement('span');
    text.textContent = label;
    link.append(text);
    return link;
  }

  function setActive(next) {
    options[active]?.setAttribute('aria-selected', 'false');
    active = next;
    const current = options[active];
    if (current) {
      current.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', current.id);
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function open() {
    popup.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  function close() {
    version++;
    setActive(-1);
    popup.hidden = true;
    input.setAttribute('aria-expanded', 'false');
  }

  /** @param {HTMLAnchorElement[]} next @param {string} message */
  function show(next, message) {
    setActive(-1);
    options = next;
    list.replaceChildren(...options);
    list.hidden = !options.length;
    note.textContent = message;
    note.hidden = !message;
    open();
  }

  async function update() {
    const text = input.value.trim();
    const current = ++version;
    if (!text) {
      options = [];
      list.replaceChildren();
      close();
      status.textContent = '';
      return;
    }
    let index;
    try {
      // Show a placeholder only if the index takes a moment.
      const pending = setTimeout(() => current === version && show([], 'Loading…'), 150);
      index = await loadIndex(indexURL).finally(() => clearTimeout(pending));
    } catch {
      if (current !== version) return;
      show([], 'Suggestions are unavailable. Press Enter to search.');
      status.textContent = 'Suggestions are unavailable.';
      return;
    }
    if (current !== version || input.value.trim() !== text) return;
    const matches = findMatches(index, text);
    const shown = matches.slice(0, SHOWN).map((item, i) =>
      option(`site-search-option-${i}`, new URL(item.path, siteRoot).href, item.label, item.preview));
    if (matches.length) {
      shown.push(option('site-search-option-all', searchURL(text),
        matches.length > SHOWN ? `See all ${matches.length} results` : 'Open in search'));
    }
    show(shown, matches.length ? '' : 'No matching learning material.');
    status.textContent = matches.length
      ? `${matches.length} ${matches.length === 1 ? 'result' : 'results'}, ${Math.min(matches.length, SHOWN)} suggested. Use the arrow keys to choose.`
      : 'No matching learning material.';
  }

  /** @param {number} step */
  function move(step) {
    if (popup.hidden) {
      if (input.value.trim()) void update();
      return;
    }
    if (!options.length) return;
    // -1 is the field itself, so the cycle passes back through what was typed.
    const count = options.length + 1;
    setActive(((active + 1 + step + count) % count) - 1);
  }

  input.addEventListener('input', () => void update());
  input.addEventListener('focus', () => {
    void loadIndex(indexURL).catch(() => {});
    if (input.value.trim() && popup.hidden) void update();
  });
  input.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.altKey && event.key === 'ArrowDown') {
      event.preventDefault();
      if (popup.hidden) void update();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      move(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter' && !popup.hidden && options[active]) {
      event.preventDefault();
      const target = options[active].href;
      close();
      location.assign(target);
    } else if (event.key === 'Escape') {
      if (!popup.hidden) {
        event.preventDefault();
        close();
      } else if (input.value) {
        event.preventDefault();
        input.value = '';
        status.textContent = '';
      }
    } else if (event.key === 'Tab') {
      close();
    }
  });

  // Keep focus in the field while a suggestion is pressed, so the field's
  // blur doesn't close the list before the click lands.
  popup.addEventListener('pointerdown', event => event.preventDefault());
  popup.addEventListener('pointermove', event => {
    const target = /** @type {Element} */ (event.target).closest?.('[role="option"]');
    const at = options.indexOf(/** @type {HTMLAnchorElement} */ (target));
    if (at >= 0 && at !== active) setActive(at);
  });
  popup.addEventListener('click', event => {
    if (/** @type {Element} */ (event.target).closest?.('[role="option"]')) close();
  });
  form.addEventListener('focusout', event => {
    if (!form.contains(/** @type {Node | null} */ (event.relatedTarget))) close();
  });
  document.addEventListener('pointerdown', event => {
    if (!form.contains(/** @type {Node} */ (event.target))) close();
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    const text = input.value.trim();
    close();
    location.assign(searchURL(text));
  });

  // Coming back through history restores the page as it was; start closed.
  addEventListener('pageshow', event => { if (event.persisted) close(); });
}
