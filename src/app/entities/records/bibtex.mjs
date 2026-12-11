// Read and write entry fields as BibTeX text, including TeX grouping and
// commands. Ported from theadoc-desktop's backend/bibtex.py.
import { caseFold } from '../../../shared/signals.mjs';

export const TYPE = /[a-zA-Z][a-zA-Z0-9_-]*/uy;
export const FIELD = /[a-zA-Z][a-zA-Z0-9_:.+/-]*/uy;
export const TOKEN = /[^\s"#%'(),={}\\]+/uy;
export const DIRECTIVES = new Set(['string', 'preamble', 'comment']);
const MONTHS = Object.fromEntries('jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
  .map((month, i) => [month, 'January February March April May June July August September October November December'.split(' ')[i]]));

/** Whether `pattern` (sticky) matches all of `text`. @param {RegExp} pattern @param {string} text */
export function fullMatch(pattern, text) {
  pattern.lastIndex = 0;
  const match = pattern.exec(text);
  return !!match && match[0].length === text.length;
}

const space = /\s/u;

export class Reader {
  /** @param {string} text */
  constructor(text) {
    this.text = text;
    this.pos = 0;
    this.macros = { ...MONTHS };
  }

  skip() {
    while (this.pos < this.text.length) {
      const char = this.text[this.pos];
      if (space.test(char)) this.pos += 1;
      else if (char === '%') {
        const end = this.text.indexOf('\n', this.pos);
        this.pos = end < 0 ? this.text.length : end + 1;
      } else break;
    }
  }

  eat(char) {
    this.skip();
    if (this.text.startsWith(char, this.pos)) {
      this.pos += 1;
      return true;
    }
    return false;
  }

  expect(char) {
    if (!this.eat(char)) this.fail(`expected ${char}`);
  }

  /** @returns {never} */
  fail(message) {
    const line = this.text.slice(0, this.pos).split('\n').length;
    throw new Error(`BibTeX line ${line}: ${message}.`);
  }

  token(pattern, label) {
    this.skip();
    pattern.lastIndex = this.pos;
    const match = pattern.exec(this.text);
    if (!match) this.fail(`expected ${label}`);
    this.pos = pattern.lastIndex;
    return match[0];
  }

  literal(closer) {
    const start = this.pos;
    let depth = 0;
    const opener = closer === ')' ? '(' : '{';
    const close = closer === ')' ? ')' : '}';
    while (this.pos < this.text.length) {
      const char = this.text[this.pos];
      this.pos += 1;
      if (char === '\\') this.pos += 1;
      else if (depth === 0 && char === closer) return this.text.slice(start, this.pos - 1);
      else if (char === opener) depth += 1;
      else if (char === close) {
        if (!depth) this.fail('unbalanced braces');
        depth -= 1;
      }
    }
    this.fail(`missing closing ${closer}`);
  }

  value() {
    const parts = [];
    for (;;) {
      if (this.eat('{')) parts.push(this.literal('}'));
      else if (this.eat('"')) parts.push(this.literal('"'));
      else {
        const word = this.token(TOKEN, 'a field value');
        if (/^[0-9]+$/u.test(word)) parts.push(word);
        else if (Object.hasOwn(this.macros, word.toLowerCase())) parts.push(this.macros[word.toLowerCase()]);
        else this.fail(`undefined string ${word}`);
      }
      if (!this.eat('#')) return parts.join('');
    }
  }

  fields(closer) {
    const fields = {};
    while (!this.eat(closer)) {
      const name = this.token(FIELD, 'a field name').toLowerCase();
      this.expect('=');
      if (Object.hasOwn(fields, name)) this.fail(`repeated field ${name}`);
      fields[name] = this.value();
      if (!this.eat(',')) {
        this.expect(closer);
        break;
      }
    }
    return fields;
  }

  entries() {
    // BibTeX ignores free text between entries.
    const outside = /%[^\n]*|@/gu;
    const entries = [];
    for (;;) {
      outside.lastIndex = this.pos;
      const match = outside.exec(this.text);
      if (!match) break;
      this.pos = outside.lastIndex;
      if (match[0] !== '@') continue;
      const type = this.token(TYPE, 'an entry type').toLowerCase();
      let closer;
      if (this.eat('{')) closer = '}';
      else if (this.eat('(')) closer = ')';
      else this.fail('expected { or (');
      if (type === 'comment') this.literal(closer);
      else if (type === 'string' || type === 'preamble') {
        if (type === 'string') {
          const name = this.token(TOKEN, 'a string name').toLowerCase();
          this.expect('=');
          this.macros[name] = this.value();
        } else this.value();
        this.eat(',');
        this.expect(closer);
      } else {
        const key = this.token(TOKEN, 'a citation key');
        let fields = {};
        if (this.eat(',')) fields = this.fields(closer);
        else this.expect(closer);
        entries.push({ citationKey: key, bibtexType: type, fields });
      }
    }
    if (!entries.length) throw new Error('No BibTeX entries found.');
    return entries;
  }
}

/** Whether a field value's braces group properly. @param {unknown} value */
export function validValue(value) {
  if (typeof value !== 'string') return false;
  try {
    return new Reader(value + '}').literal('}') === value;
  } catch {
    return false;
  }
}

const caseFoldCompare = (a, b) => {
  const x = caseFold(a.citationKey), y = caseFold(b.citationKey);
  return x < y ? -1 : x > y ? 1 : 0;
};

/** @param {Iterable<{ citationKey: string, bibtexType: string, fields: Record<string, string> }>} entries */
export function render(entries) {
  const lines = ['% Generated by theadoc Academic Sources', ''];
  for (const entry of [...entries].sort(caseFoldCompare)) {
    lines.push(`@${entry.bibtexType}{${entry.citationKey},`);
    for (const [name, value] of Object.entries(entry.fields)) lines.push(`  ${name} = {${value}},`);
    lines.push('}', '');
  }
  return lines.join('\n') + '\n';
}

// Used only for the artifact display name. Keep the original field for export.
const ACCENTS = Object.fromEntries([..."`'^\"~=.uvHckr"].map((accent, i) => [accent, [...'̧̨̀́̂̈̃̄̇̆̌̋̊'][i]]));
const LETTERS = {
  ss: 'ß', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', aa: 'å',
  AA: 'Å', o: 'ø', O: 'Ø', l: 'ł', L: 'Ł', i: 'ı', j: 'ȷ',
  textendash: '–', textemdash: '—', ldots: '…', dots: '…',
  textellipsis: '…', textbackslash: '\\', textasciitilde: '~',
  textasciicircum: '^', textunderscore: '_',
  TeX: 'TeX', LaTeX: 'LaTeX', BibTeX: 'BibTeX',
};
const TITLE_TOKEN = /\\(?:(?<accent>[`'^"~=.uvHckr])\s*(?:\{(?<braced>\\?[A-Za-z])\}|(?<plain>\\?[A-Za-z])(?![A-Za-z]))|(?<command>[A-Za-z]+)\s*(?:\{\})?|(?<escaped>.))|[{}~]|---?/gu;

/** A title's display text: TeX accents and commands resolved, grouping dropped. @param {string} value */
export function displayTitle(value) {
  return value.replace(TITLE_TOKEN, (whole, ...rest) => {
    const groups = rest.at(-1);
    if (groups.accent) return (groups.braced ?? groups.plain).replace(/^\\/u, '') + ACCENTS[groups.accent];
    if (groups.command) return LETTERS[groups.command] ?? '';
    if (groups.escaped !== undefined) {
      const char = groups.escaped;
      return ' \\,:;!'.includes(char) ? ' ' : char === '-' ? '' : char;
    }
    return { '~': ' ', '--': '–', '---': '—' }[whole] ?? '';
  }).normalize('NFC');
}
