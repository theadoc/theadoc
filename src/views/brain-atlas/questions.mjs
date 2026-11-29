// Builds questions for the ladder and the texts around them: options per level,
// hints with partial credit, and sentences that compare two regions' positions.

/**
 * @typedef {{ id: string, label: string, category: string, centroid: number[], area: number,
 *   members?: string[], neighbours: { id: string, d: number }[], views: { dir: number[], up: number[], hemi: string, fade: string[] }[],
 *   slices: Record<string, [number, number]>, sides: string[] }} Region
 * @typedef {{ byId: Map<string, Region>, parents: Map<string, string[]>, groupOf: Map<string, { id: string, title: string, regions: string[] }>,
 *   order: string[], glosses: Record<string, { term: string, language: string, meaning: string }> }} Atlas
 * @typedef {{ region: string, level: 1 | 2 | 3 | 4 | 5, mode: 'choose' | 'find', stage: '3d' | 'slice',
 *   options: string[], view: 0 | 1, anchors: boolean, slice?: { axis: string, index: number } }} Question
 */

export const HINT_COST = 0.2;
const MIN_HINTED_SCORE = 0.4;

/** @param {Region[]} regions @param {{ id: string, title: string, regions: string[] }[]} groups @param {Atlas['glosses']} glosses @returns {Atlas} */
export function indexAtlas(regions, groups, glosses) {
  const byId = new Map(regions.map(region => [region.id, region]));
  /** @type {Map<string, string[]>} */
  const parents = new Map();
  for (const region of regions) for (const member of region.members ?? []) parents.set(member, [...(parents.get(member) ?? []), region.id]);
  const groupOf = new Map(groups.flatMap(group => group.regions.map(id => [id, group])));
  return { byId, parents, groupOf, order: groups.flatMap(group => group.regions), glosses };
}

/** Regions that would make an unfair distractor for `id`: itself, its parts and its composites. @param {Atlas} atlas @param {string} id */
function related(atlas, id) {
  return new Set([id, ...(atlas.byId.get(id)?.members ?? []), ...(atlas.parents.get(id) ?? [])]);
}

/** @template T @param {T[]} list @param {() => number} random */
export function shuffle(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Broad kind of tissue, so close-neighbour options compare like with like. @param {string} category */
export function family(category) {
  if (category === 'tracts' || category === 'white_matter') return 'white';
  if (category === 'deep_grey' || category === 'diencephalon' || category === 'brainstem') return 'grey';
  return category;
}

/** @param {number[]} a @param {number[]} b */
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Up to `count` distractors from ordered candidate lists, earlier lists first,
 * preferring regions the learner has met within each list.
 * @param {Atlas} atlas @param {string} id @param {string[][]} lists @param {number} count @param {Set<string>} known @param {() => number} random
 */
function choose(atlas, id, lists, count, known, random) {
  const banned = related(atlas, id);
  /** @type {string[]} */
  const out = [];
  for (const list of lists) {
    const pool = [...new Set(list)].filter(other => !banned.has(other) && !out.includes(other) && atlas.byId.has(other));
    const ranked = [...shuffle(pool.filter(other => known.has(other)), random), ...shuffle(pool.filter(other => !known.has(other)), random)];
    for (const other of ranked) {
      if (out.length >= count) return out;
      out.push(other);
    }
  }
  return out;
}

/**
 * @param {Atlas} atlas @param {string} id @param {1 | 2 | 3 | 4 | 5} level
 * @param {{ known: Set<string>, confusions: Record<string, number>, webgl: boolean, random?: () => number }} options
 * @returns {Question}
 */
export function makeQuestion(atlas, id, level, { known, confusions, webgl, random = Math.random }) {
  const region = /** @type {Region} */ (atlas.byId.get(id));
  const axes = Object.keys(region.slices ?? {});
  const hasSlices = axes.length > 0;
  let effective = level;
  if (level === 5 && !hasSlices) effective = 4;
  const all = atlas.order;
  const neighbours = region.neighbours.map(n => n.id);
  const confused = Object.entries(confusions).filter(([pair]) => pair.split('|').includes(id))
    .sort((a, b) => b[1] - a[1]).map(([pair]) => /** @type {string} */ (pair.split('|').find(other => other !== id)));
  const group = atlas.groupOf.get(id)?.regions ?? [];
  const sameCategory = all.filter(other => atlas.byId.get(other)?.category === region.category);
  const far = all.filter(other => {
    const r = atlas.byId.get(other);
    return r && r.category !== region.category && distance(r.centroid, region.centroid) > 40;
  });
  /** @type {string[]} */
  let distractors;
  if (effective === 1) distractors = choose(atlas, id, [far, all], 1, known, random);
  else if (effective === 2) distractors = choose(atlas, id, [group, sameCategory, neighbours, all], 3, known, random);
  else {
    const kin = neighbours.filter(other => family(atlas.byId.get(other)?.category ?? '') === family(region.category));
    const kinFar = sameCategory.length ? all.filter(other => family(atlas.byId.get(other)?.category ?? '') === family(region.category))
      .sort((a, b) => distance(/** @type {Region} */ (atlas.byId.get(a)).centroid, region.centroid)
        - distance(/** @type {Region} */ (atlas.byId.get(b)).centroid, region.centroid)).slice(0, 10) : [];
    distractors = choose(atlas, id, [confused, kin, kinFar, neighbours, group, all], effective === 3 ? 3 : 4, known, random);
  }
  const mode = effective >= 4 ? 'find' : 'choose';
  const stage = !webgl || effective === 5 ? 'slice' : '3d';
  /** @type {Question} */
  const question = {
    region: id, level: effective, mode: effective === 5 && random() < 0.5 ? 'choose' : mode, stage,
    options: shuffle([id, ...distractors], random), view: effective === 3 ? 1 : 0, anchors: effective <= 3,
  };
  if (stage === 'slice') {
    if (!hasSlices) throw new Error(`${id} has no slices`);
    const axis = axes[Math.floor(random() * axes.length)];
    question.slice = { axis, index: region.slices[axis][0] };
  }
  return question;
}

/** Display name in running text: "the caudate nucleus". @param {string} label */
export function nameOf(label) {
  const lower = /^[A-Z][a-z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label;
  return `the ${lower}`;
}

/**
 * Hints in the order they unlock: the group, the word origin, the first letter.
 * @param {Atlas} atlas @param {string} id @returns {string[]}
 */
export function hintsFor(atlas, id) {
  const region = /** @type {Region} */ (atlas.byId.get(id));
  const hints = [];
  const group = atlas.groupOf.get(id);
  if (group) hints.push(`It belongs to “${group.title}”.`);
  const gloss = atlas.glosses[id];
  if (gloss) hints.push(`Its name comes from ${gloss.language} “${gloss.term}”: ${gloss.meaning}.`);
  hints.push(`Its name starts with “${region.label[0]}”.`);
  return hints;
}

/** Score for a correct answer after using `hints` hints. @param {number} hints */
export const scoreFor = hints => Math.max(MIN_HINTED_SCORE, 1 - HINT_COST * hints);

const AXIS_WORDS = [['lateral to', 'medial to'], ['in front of', 'behind'], ['above', 'below']];

/**
 * How `a` lies relative to `b`, along the axis where they differ most:
 * "lateral to", "behind", "above", … Lateral compares distance from the midline.
 * @param {Region} a @param {Region} b
 */
export function relation(a, b) {
  const d = [Math.abs(a.centroid[0]) - Math.abs(b.centroid[0]), a.centroid[1] - b.centroid[1], a.centroid[2] - b.centroid[2]];
  const axis = [0, 1, 2].reduce((best, i) => (Math.abs(d[i]) > Math.abs(d[best]) ? i : best), 0);
  return AXIS_WORDS[axis][d[axis] >= 0 ? 0 : 1];
}

/** "The putamen lies lateral to the caudate nucleus." @param {Region} a @param {Region} b */
export function contrastLine(a, b) {
  const name = nameOf(a.label);
  return `${name[0].toUpperCase()}${name.slice(1)} lies ${relation(a, b)} ${nameOf(b.label)}.`;
}

/**
 * Where a region sits, relative to up to two larger nearby regions the learner
 * already knows (or the anchors).
 * @param {Atlas} atlas @param {string} id @param {Set<string>} known @param {string[]} anchors
 */
export function locationLine(atlas, id, known, anchors) {
  const region = /** @type {Region} */ (atlas.byId.get(id));
  const banned = related(atlas, id);
  const refs = region.neighbours
    .filter(n => !banned.has(n.id) && (known.has(n.id) || anchors.includes(n.id)) && n.d < 15)
    .map(n => /** @type {Region} */ (atlas.byId.get(n.id))).filter(Boolean).slice(0, 2);
  if (!refs.length) {
    const nearest = anchors.map(a => atlas.byId.get(a)).filter(r => r && !banned.has(r.id))
      .sort((x, y) => distance(/** @type {Region} */ (x).centroid, region.centroid) - distance(/** @type {Region} */ (y).centroid, region.centroid));
    if (nearest[0]) refs.push(/** @type {Region} */ (nearest[0]));
  }
  if (!refs.length) return '';
  const parts = refs.map(ref => `${relation(region, ref)} ${nameOf(ref.label)}`);
  return `It lies ${parts.join(' and ')}.`;
}

/** Records a mix-up between two regions; keeps the most frequent pairs. @param {Record<string, number>} confusions @param {string} a @param {string} b */
export function addConfusion(confusions, a, b) {
  const key = [a, b].sort().join('|');
  const out = { ...confusions, [key]: (confusions[key] ?? 0) + 1 };
  const entries = Object.entries(out).sort((x, y) => y[1] - x[1]).slice(0, 50);
  return Object.fromEntries(entries);
}
