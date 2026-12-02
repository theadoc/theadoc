// Drag-and-drop ordering: cards start in a pool and go into a row of slots.
// Pointer events drive it, so touch works like a mouse. Dropping a card on a
// filled slot pushes the card there towards the nearest free slot, away from
// the side the dragged card comes in on; every move animates (FLIP, with the
// Web Animations API). Keyboard: Space or Enter picks a card up, arrow keys
// move it, Space or Enter drops it and Escape cancels. A tap moves a card from
// the pool to the first free slot, or from a slot back to the pool.

/**
 * @typedef {{ pool: string[], slots: (string | null)[] }} Arrangement
 * @typedef {{ target: 'pool' } | { target: 'slot', index: number, side: 'left' | 'right' }} Drop
 */

const MOVE_MS = 200;
const DRAG_THRESHOLD = 5;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Where a card ends up when dropped: on a filled slot, the occupant (and any
 * neighbours in the way) shifts towards the nearest free slot on the side the
 * card does not come in on, or the other side when that one is full. Pure.
 * @param {Arrangement} arrangement without the dragged card @param {string} card @param {Drop} drop
 * @returns {Arrangement}
 */
export function dropInto({ pool, slots }, card, drop) {
  if (drop.target === 'pool') return { pool: [...pool, card], slots: [...slots] };
  const next = [...slots];
  const at = drop.index;
  if (next[at] !== null) {
    const free = (/** @type {number} */ step) => {
      for (let i = at + step; i >= 0 && i < next.length; i += step) if (next[i] === null) return i;
      return -1;
    };
    // Coming in on the right half pushes the occupant left, and vice versa.
    const first = drop.side === 'right' ? -1 : 1;
    let step = first;
    let gap = free(step);
    if (gap < 0) { step = -first; gap = free(step); }
    if (gap < 0) return { pool: [...pool, card], slots: next };
    for (let i = gap; i !== at; i -= step) next[i] = next[i - step];
  }
  next[at] = card;
  return { pool: [...pool], slots: next };
}

/**
 * @param {{ pool: HTMLElement, slots: HTMLElement[], cards: Map<string, HTMLElement>,
 *   onChange?: (arrangement: Arrangement) => void, announce?: (message: string) => void }} options
 */
export function createOrdering({ pool, slots, cards, onChange, announce }) {
  /** @type {Arrangement} */
  let arrangement = { pool: [...cards.keys()], slots: slots.map(() => null) };
  let locked = false;
  const ghost = document.createElement('div');
  ghost.className = 'ghost';
  ghost.setAttribute('aria-hidden', 'true');
  const label = (/** @type {string} */ id) => /** @type {HTMLElement} */ (cards.get(id)).dataset.label ?? id;

  const without = (/** @type {string} */ id) => ({
    pool: arrangement.pool.filter(other => other !== id),
    slots: arrangement.slots.map(other => other === id ? null : other),
  });

  /**
   * Moves cards to match an arrangement, animating each from where it was.
   * The dragged card, if any, is shown as a ghost at its drop spot.
   * @param {Arrangement} shown @param {string} [lifted]
   */
  function render(shown, lifted) {
    const before = new Map([...cards].filter(([id]) => id !== lifted).map(([id, card]) => [id, card.getBoundingClientRect()]));
    const place = (/** @type {HTMLElement} */ parent, /** @type {string} */ id) => {
      parent.append(id === lifted ? ghost : /** @type {HTMLElement} */ (cards.get(id)));
    };
    if (lifted && !shown.pool.includes(lifted) && !shown.slots.includes(lifted)) ghost.remove();
    for (const id of shown.pool) place(pool, id);
    shown.slots.forEach((id, i) => {
      const slot = slots[i];
      for (const child of [...slot.children]) {
        // The lifted card keeps its place in the DOM so it keeps the pointer capture.
        if ((child.classList.contains('card') && /** @type {HTMLElement} */ (child).dataset.id !== lifted) || child === ghost) child.remove();
      }
      if (id) place(slot, id);
      slot.classList.toggle('filled', Boolean(id));
    });
    if (reduced()) return;
    for (const [id, rect] of before) {
      const card = /** @type {HTMLElement} */ (cards.get(id));
      if (!card.isConnected) continue;
      const after = card.getBoundingClientRect();
      const dx = rect.left - after.left;
      const dy = rect.top - after.top;
      if (Math.abs(dx) + Math.abs(dy) < 1) continue;
      card.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: MOVE_MS, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    }
  }

  /** @param {Arrangement} next */
  function commit(next) {
    arrangement = next;
    render(arrangement);
    onChange?.(arrangement);
  }

  // --- Pointer dragging -------------------------------------------------------

  /** @type {{ id: string, pointer: number, x: number, y: number, dx: number, dy: number, dragging: boolean, drop?: Drop } | undefined} */
  let drag;

  /** The drop under a point: a slot, by the half it is in, or the pool. @param {number} x @param {number} y @returns {Drop | undefined} */
  function dropAt(x, y) {
    for (const [index, slot] of slots.entries()) {
      const r = slot.getBoundingClientRect();
      const pad = 12;
      if (x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad) {
        return { target: 'slot', index, side: x > (r.left + r.right) / 2 ? 'right' : 'left' };
      }
    }
    const r = pool.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top - 12 && y <= r.bottom + 12) return { target: 'pool' };
    return undefined;
  }

  const sameDrop = (/** @type {Drop | undefined} */ a, /** @type {Drop | undefined} */ b) =>
    a?.target === b?.target && (a?.target !== 'slot' || (b?.target === 'slot' && a.index === b.index && a.side === b.side));

  /** @param {PointerEvent} event */
  function down(event) {
    const card = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (event.target).closest('.card'));
    if (locked || drag || !card || event.button) return;
    const rect = card.getBoundingClientRect();
    drag = { id: /** @type {string} */ (card.dataset.id), pointer: event.pointerId, x: event.clientX, y: event.clientY,
      dx: event.clientX - rect.left, dy: event.clientY - rect.top, dragging: false };
    card.setPointerCapture(event.pointerId);
  }

  /** @param {PointerEvent} event */
  function move(event) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const card = /** @type {HTMLElement} */ (cards.get(drag.id));
    if (!drag.dragging) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_THRESHOLD) return;
      drag.dragging = true;
      const rect = card.getBoundingClientRect();
      ghost.style.width = `${rect.width}px`;
      ghost.style.height = `${rect.height}px`;
      card.classList.add('dragging');
      card.style.width = `${rect.width}px`;
      // The card stays where it was in the arrangement until a drop target shows.
      drag.drop = undefined;
      render(arrangement, drag.id);
    }
    card.style.translate = `${event.clientX - drag.dx}px ${event.clientY - drag.dy}px`;
    // The centre of the card decides, so pushing it half over a card counts.
    const rect = card.getBoundingClientRect();
    const drop = dropAt(rect.left + rect.width / 2, rect.top + rect.height / 2);
    if (!sameDrop(drop, drag.drop)) {
      drag.drop = drop;
      render(drop ? dropInto(without(drag.id), drag.id, drop) : arrangement, drag.id);
    }
  }

  /** @param {PointerEvent} event */
  function up(event) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const { id, dragging, drop } = drag;
    drag = undefined;
    const card = /** @type {HTMLElement} */ (cards.get(id));
    if (!dragging) {
      if (event.type === 'pointerup') tap(id);
      return;
    }
    const from = card.getBoundingClientRect();
    card.classList.remove('dragging');
    card.style.translate = card.style.width = '';
    ghost.remove();
    commit(drop && event.type === 'pointerup' ? dropInto(without(id), id, drop) : arrangement);
    if (!reduced()) {
      const to = card.getBoundingClientRect();
      card.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, { transform: 'none' }],
        { duration: MOVE_MS, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    }
  }

  /** A tap: pool to the first free slot, slot back to the pool. @param {string} id */
  function tap(id) {
    const index = arrangement.slots.indexOf(id);
    if (index >= 0) { commit({ pool: [...arrangement.pool, id], slots: arrangement.slots.map(other => other === id ? null : other) }); return; }
    const free = arrangement.slots.indexOf(null);
    if (free >= 0) commit(dropInto(without(id), id, { target: 'slot', index: free, side: 'left' }));
  }

  // --- Keyboard -----------------------------------------------------------------

  /** @type {{ id: string, at: number } | undefined} */
  let held;
  /** Positions a held card cycles through: the pool, then each slot. */
  const positions = () => slots.length + 1;
  const placement = (/** @type {number} */ at) => /** @type {Drop} */ (at === 0 ? { target: 'pool' } : { target: 'slot', index: at - 1, side: 'left' });
  const describe = (/** @type {number} */ at) => at === 0 ? 'the pool' : `position ${at} of ${slots.length}`;

  /** @param {KeyboardEvent} event */
  function key(event) {
    const card = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (event.target).closest('.card'));
    if (locked || !card || drag) return;
    const id = /** @type {string} */ (card.dataset.id);
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      if (!held) {
        const index = arrangement.slots.indexOf(id);
        held = { id, at: index + 1 };
        card.classList.add('held');
        card.setAttribute('aria-pressed', 'true');
        announce?.(`Picked up ${label(id)}. Use the arrow keys to move it, Space to drop.`);
      } else {
        const next = dropInto(without(held.id), held.id, placement(held.at));
        card.classList.remove('held');
        card.setAttribute('aria-pressed', 'false');
        announce?.(`Dropped ${label(held.id)} in ${describe(held.at)}.`);
        held = undefined;
        commit(next);
        card.focus();
      }
    } else if (held && /^Arrow/.test(event.key)) {
      event.preventDefault();
      const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
      held.at = (held.at + step + positions()) % positions();
      render(dropInto(without(held.id), held.id, placement(held.at)));
      card.focus();
      announce?.(describe(held.at));
    } else if (held && event.key === 'Escape') {
      card.classList.remove('held');
      card.setAttribute('aria-pressed', 'false');
      held = undefined;
      render(arrangement);
      card.focus();
      announce?.('Move cancelled.');
    }
  }

  const root = /** @type {HTMLElement} */ (pool.parentElement);
  root.addEventListener('pointerdown', down);
  root.addEventListener('pointermove', move);
  root.addEventListener('pointerup', up);
  root.addEventListener('pointercancel', up);
  root.addEventListener('keydown', key);
  for (const card of cards.values()) {
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-pressed', 'false');
  }
  render(arrangement);

  return {
    get arrangement() { return arrangement; },
    /** Stops all interaction. */
    lock() {
      locked = true;
      for (const card of cards.values()) { card.tabIndex = -1; card.removeAttribute('role'); card.removeAttribute('aria-pressed'); }
    },
    /** Moves the cards into these slots, animated. @param {string[]} order */
    show(order) { commit({ pool: [], slots: order }); },
  };
}
