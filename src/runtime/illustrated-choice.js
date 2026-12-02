let nextGroup = 0;

/**
 * @typedef {{path: string, color?: string}} ChoiceStroke
 * @typedef {{id: string, title: string, drawing?: string | ChoiceStroke[]}} IllustratedOption
 */

/**
 * Mount a single-choice setting in an existing fieldset. Drawings use SVG path
 * data on a shared 48 × 48 canvas. The visible title names each native radio.
 * @param {HTMLFieldSetElement} root
 * @param {IllustratedOption[]} options
 * @param {{required?: boolean}} [settings]
 */
export function illustratedChoice(root, options, { required = false } = {}) {
  const name = 'theadoc-choice-' + ++nextGroup;
  const list = document.createElement('div');
  list.className = 'theadoc-choice-list';
  root.classList.add('theadoc-choice');
  root.append(list);
  /** @type {Map<string, HTMLInputElement>} */
  const radios = new Map();

  /** @param {IllustratedOption[]} choices */
  function setOptions(choices) {
    radios.clear();
    list.replaceChildren(...choices.map(({ id, title, drawing }) => {
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = name;
      radio.value = id;
      radio.required = required;
      radios.set(id, radio);

      const label = document.createElement('label');
      const card = document.createElement('span');
      card.className = 'theadoc-choice-card';
      if (drawing) {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('viewBox', '0 0 48 48');
        svg.setAttribute('aria-hidden', 'true');
        const strokes = typeof drawing === 'string' ? [{ path: drawing }] : drawing;
        for (const stroke of strokes) {
          const path = document.createElementNS(ns, 'path');
          path.setAttribute('d', stroke.path);
          if (stroke.color) path.style.color = stroke.color;
          svg.append(path);
        }
        card.append(svg);
      }
      card.append(title);
      label.append(radio, card);
      return label;
    }));
    list.dataset.layout = choices.length > 6 ? 'rows' : 'cards';
  }

  setOptions(options);
  return {
    setOptions,
    get value() {
      return [...radios.values()].find(radio => radio.checked)?.value ?? '';
    },
    set value(id) {
      for (const [value, radio] of radios) radio.checked = value === id;
    },
    focus() {
      (radios.get(this.value) ?? radios.values().next().value)?.focus();
    },
  };
}
