// What the views' tags say about how views and topics hang together: which
// tags are worth a front-page row, which views are related to a tag without
// carrying it, and which tags go together. Nothing here is set by hand; it all
// follows from each view's `tags` in view.yml.
import { tagKey, tagSlug } from '../src/shared/tags.mjs';

/**
 * @typedef {{ slug: string, title: string, tags?: string[] }} Entry
 * @typedef {{ key: string, name: string, slug: string, views: Entry[] }} Tag
 */

/**
 * Every tag, by key, with its views in catalog order. The name is the
 * spelling with the most capitals (`MRI` over `mri`), else the first met.
 * Fails when two tags would share a page.
 * @param {Entry[]} entries @returns {Map<string, Tag>}
 */
export function tagIndex(entries) {
  /** @type {Map<string, Tag>} */
  const tags = new Map();
  for (const entry of entries) {
    for (const name of entry.tags ?? []) {
      const key = tagKey(name);
      const tag = tags.get(key) ?? { key, name: name.trim(), slug: tagSlug(name), views: [] };
      const capitals = (/** @type {string} */ text) => text.replace(/\P{Lu}/gu, '').length;
      if (capitals(name.trim()) > capitals(tag.name)) tag.name = name.trim();
      if (!tag.views.includes(entry)) tag.views.push(entry);
      tags.set(key, tag);
    }
  }
  /** @type {Map<string, string>} */
  const slugs = new Map();
  for (const { key, slug } of tags.values()) {
    const other = slugs.get(slug);
    if (other) throw new Error(`Tags "${other}" and "${key}" would share the page tags/${slug}/; spell them alike`);
    slugs.set(slug, key);
  }
  return tags;
}

/** @param {Set<Entry>} a @param {Set<Entry>} b */
const jaccard = (a, b) => {
  let shared = 0;
  for (const item of a) if (b.has(item)) shared++;
  return shared / (a.size + b.size - shared);
};

/**
 * Tags worth a row: carried by at least `min` views, most views first. A tag
 * whose views are nearly those of a larger chosen tag (`overlap` or more of
 * the views of both are shared, as vocabulary with languages) would repeat
 * that row and is left out. A narrower shelf inside a broader one stays.
 * @param {Map<string, Tag>} tags @param {number} min @param {number} [overlap]
 * @returns {Tag[]}
 */
export function rowTags(tags, min, overlap = 0.8) {
  const candidates = [...tags.values()].filter(({ views }) => views.length >= min)
    .sort((a, b) => b.views.length - a.views.length || a.key.localeCompare(b.key));
  /** @type {{ tag: Tag, set: Set<Entry> }[]} */
  const chosen = [];
  for (const tag of candidates) {
    const set = new Set(tag.views);
    if (!chosen.some(other => jaccard(other.set, set) >= overlap)) chosen.push({ tag, set });
  }
  return chosen.map(({ tag }) => tag);
}

/**
 * Views that do not carry the tag but whose other tags resemble those of the
 * views that do. A tag counts by the share of the tag's views that carry it,
 * and more the rarer it is, so `mri` says more than `physics`; a view with
 * many tags does not win by number alone. Views scoring under a quarter of
 * the best are left out.
 * @param {Map<string, Tag>} tags @param {Entry[]} entries @param {string} key @param {number} [limit]
 * @returns {Entry[]}
 */
export function relatedViews(tags, entries, key, limit = 12) {
  const tag = tags.get(key);
  if (!tag) return [];
  /** @type {Map<string, number>} */
  const profile = new Map();
  for (const view of tag.views) {
    for (const other of new Set((view.tags ?? []).map(tagKey))) {
      if (other !== key) profile.set(other, (profile.get(other) ?? 0) + 1 / tag.views.length);
    }
  }
  const scored = entries.filter(entry => !tag.views.includes(entry)).map(entry => {
    const own = [...new Set((entry.tags ?? []).map(tagKey))];
    const sum = own.reduce((total, other) => total
      + (profile.get(other) ?? 0) * Math.log(entries.length / /** @type {Tag} */ (tags.get(other)).views.length), 0);
    return { entry, score: own.length ? sum / Math.sqrt(own.length) : 0 };
  }).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score || a.entry.slug.localeCompare(b.entry.slug));
  const best = scored[0]?.score ?? 0;
  return scored.filter(({ score }) => score >= best / 4).slice(0, limit).map(({ entry }) => entry);
}

/**
 * Tags that share views with this one, most shared views first, then the
 * narrower tag, for which sharing says more.
 * @param {Map<string, Tag>} tags @param {string} key @param {number} [limit]
 * @returns {{ tag: Tag, shared: number }[]}
 */
export function relatedTags(tags, key, limit = 12) {
  const tag = tags.get(key);
  if (!tag) return [];
  return [...tags.values()].filter(other => other.key !== key)
    .map(other => ({ tag: other, shared: other.views.filter(view => tag.views.includes(view)).length }))
    .filter(({ shared }) => shared > 0)
    .sort((a, b) => b.shared - a.shared || a.tag.views.length - b.tag.views.length || a.tag.key.localeCompare(b.tag.key))
    .slice(0, limit);
}
