// The staged year exercise: the learner narrows a date down block by block,
// first the millennium or century, then the decade, then the year. Pure, so
// tests can check how stages adapt to a story's span and a date's precision.

/** @typedef {'year' | 'decade' | 'century'} Precision */
/** @typedef {{ from: number, to: number, label: string }} Block */
/** @typedef {{ unit: number, range: [number, number], blocks: Block[] }} Stage */

/** Block sizes in years, largest first. */
export const UNITS = [1000, 100, 10, 1];
const UNIT_OF = { century: 100, decade: 10, year: 1 };
/** The first stage should offer at least two and ideally at most this many blocks. */
export const MAX_BLOCKS = 12;

const ordinal = (/** @type {number} */ n) => {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${suffix}`;
};

/** A readable name for the block of `unit` years starting at `from`. @param {number} unit @param {number} from */
export function blockLabel(unit, from) {
  if (unit === 1) return from < 0 ? `${-from} BC` : String(from);
  if (unit === 10) return from < 0 ? `${-from}s BC` : `${from}s`;
  if (unit === 100) return from < 0 ? `${ordinal(-from / 100)} c. BC` : `${ordinal(from / 100 + 1)} c.`;
  return from < 0 ? `${-from}–${-(from + unit - 1)} BC` : `${from}–${from + unit - 1}`;
}

const floorTo = (/** @type {number} */ year, /** @type {number} */ unit) => Math.floor(year / unit) * unit;

/** Blocks of `unit` years covering `range`, clipped to it. @param {number} unit @param {[number, number]} range @returns {Block[]} */
export function blocksAt(unit, [start, end]) {
  /** @type {Block[]} */
  const blocks = [];
  for (let from = floorTo(start, unit); from <= end; from += unit) {
    blocks.push({ from: Math.max(from, start), to: Math.min(from + unit - 1, end), label: blockLabel(unit, from) });
  }
  return blocks;
}

/**
 * The stages for finding `year` within a story's `domain`. The first stage uses
 * the largest unit the domain spans one and a half times over, in 2 to
 * MAX_BLOCKS blocks. Stages go down to the date's precision and skip any
 * stage with a single block.
 * @param {[number, number]} domain @param {number} year @param {Precision} [precision]
 * @returns {Stage[]}
 */
export function stagesFor(domain, year, precision = 'year') {
  const finest = UNIT_OF[precision];
  const units = UNITS.filter(unit => unit >= finest);
  const count = (/** @type {number} */ unit) => blocksAt(unit, domain).length;
  const span = domain[1] - domain[0] + 1;
  // A unit only makes sense when the story spans well over one of its blocks:
  // 1930–2000 is asked by decades, not as "20th or 21st century".
  const first = units.find(unit => span >= 1.5 * unit && count(unit) >= 2 && count(unit) <= MAX_BLOCKS)
    ?? units.find(unit => count(unit) >= 2 && count(unit) <= MAX_BLOCKS)
    ?? units.find(unit => count(unit) >= 2) ?? finest;
  /** @type {Stage[]} */
  const stages = [];
  /** @type {[number, number]} */
  let range = domain;
  for (const unit of units.filter(unit => unit <= first)) {
    const blocks = blocksAt(unit, range);
    if (blocks.length > 1) stages.push({ unit, range, blocks });
    const hit = blocks.find(block => year >= block.from && year <= block.to) ?? blocks[0];
    range = [hit.from, hit.to];
  }
  return stages;
}

/** The index of the block holding `year`. @param {Stage} stage @param {number} year */
export const correctBlock = (stage, year) => stage.blocks.findIndex(block => year >= block.from && year <= block.to);

/** Score in [0, 1]: each stage loses credit for every wrong block tried. @param {Stage[]} stages @param {number[]} wrong */
export function stagedScore(stages, wrong) {
  if (!stages.length) return 1;
  return stages.reduce((sum, stage, i) => sum + 1 - Math.min(1, (wrong[i] ?? 0) / Math.max(1, stage.blocks.length - 1)), 0) / stages.length;
}
