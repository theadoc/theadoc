// Tags name topics. Two spellings that differ only in case are one tag, and
// each tag has a page at `tags/<slug>/`. The build and the browser share this.

/** The tag's identity: its spelling, lower-cased. @param {string} tag */
export const tagKey = tag => tag.trim().toLowerCase();

/** The tag page's folder name, such as `k-space` or `lorentz-force`. @param {string} tag */
export const tagSlug = tag => tagKey(tag).normalize('NFKD').replace(/\p{M}/gu, '')
  .replace(/[^a-z0-9]+/gu, '-').replace(/^-|-$/gu, '') || 'tag';

/**
 * A tag as a heading: `magnetic field` becomes `Magnetic field`; a tag
 * spelled with capitals of its own, such as `fMRI`, stays as it is.
 * @param {string} tag
 */
export const tagTitle = tag => (/\p{Lu}/u.test(tag.split(/\s/u)[0]) ? tag : tag.charAt(0).toUpperCase() + tag.slice(1));
