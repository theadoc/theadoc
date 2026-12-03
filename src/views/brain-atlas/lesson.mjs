// Builds lesson.json for the brain atlas from the authored curriculum, the
// sourced word origins and facts, and the atlas regions. Every region lands in
// exactly one group; composites come before their parts.

const TIERS = ['established', 'single-study'];
/** Longest core line: short enough to pin next to the region in the model. */
export const CORE_MAX = 80;

/** @param {unknown} value @param {string} where */
function text(value, where) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${where} must be a nonempty string`);
  return value.trim();
}

/** @param {unknown} value @param {string} where */
function url(value, where) {
  const s = text(value, where);
  if (!/^https?:\/\/\S+$/.test(s)) throw new Error(`${where} must be an http(s) URL`);
  return s;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * @param {{ curriculum: any, glosses: any, facts: any, core?: any, regions: { id: string, category: string, area: number, members?: string[] }[] }} input
 */
export function buildLesson({ curriculum, glosses, facts, core, regions }) {
  const byId = new Map(regions.map(region => [region.id, region]));
  const assigned = new Map();
  /** @type {{ id: string, title: string, regions: string[] }[]} */
  const groups = [];
  const raw = curriculum?.groups;
  if (!Array.isArray(raw) || !raw.length) throw new Error('curriculum.groups must be a nonempty list');
  for (const group of raw) {
    const id = text(group.id, 'group.id');
    groups.push({ id, title: text(group.title, `${id}.title`), regions: [] });
  }
  const take = (/** @type {number} */ index, /** @type {string} */ id) => {
    if (!byId.has(id)) throw new Error(`Group ${groups[index].id} names unknown region ${id}`);
    if (assigned.has(id)) throw new Error(`Region ${id} is in both ${assigned.get(id)} and ${groups[index].id}`);
    assigned.set(id, groups[index].id);
    groups[index].regions.push(id);
  };
  raw.forEach((group, index) => (group.regions ?? []).forEach((/** @type {string} */ id) => take(index, id)));
  const bySize = (/** @type {{ area: number }} */ a, /** @type {{ area: number }} */ b) => b.area - a.area;
  raw.forEach((group, index) => {
    if (group.select) {
      const exclude = group.select.exclude ? new RegExp(group.select.exclude) : null;
      regions.filter(region => !assigned.has(region.id) && region.category === group.select.category
        && !(exclude && exclude.test(region.id))).sort(bySize).forEach(region => take(index, region.id));
    }
  });
  raw.forEach((group, index) => {
    if (group.rest) regions.filter(region => !assigned.has(region.id)).sort(bySize).forEach(region => take(index, region.id));
  });
  const unassigned = regions.filter(region => !assigned.has(region.id)).map(region => region.id);
  if (unassigned.length) throw new Error(`Regions without a group: ${unassigned.join(', ')}`);
  const order = groups.flatMap(group => group.regions);
  for (const region of regions) {
    for (const member of region.members ?? []) {
      if (order.indexOf(member) < order.indexOf(region.id)) throw new Error(`${member} comes before its composite ${region.id}`);
    }
  }

  /** @type {Record<string, { term: string, language: string, meaning: string, source: { name: string, url: string }, reviewed: boolean }>} */
  const glossOut = {};
  for (const gloss of glosses?.glosses ?? []) {
    const region = text(gloss.region, 'gloss.region');
    if (!byId.has(region)) throw new Error(`Gloss for unknown region ${region}`);
    glossOut[region] = {
      term: text(gloss.term, `${region} gloss term`),
      language: text(gloss.language, `${region} gloss language`),
      meaning: text(gloss.meaning, `${region} gloss meaning`),
      source: { name: text(gloss.source?.name, `${region} gloss source`), url: url(gloss.source?.url, `${region} gloss url`) },
      reviewed: gloss.reviewed === true,
    };
  }

  /** @type {Record<string, any[]>} */
  const factOut = {};
  const seen = new Set();
  for (const fact of facts?.facts ?? []) {
    const id = text(fact.id, 'fact.id');
    if (!uuid.test(id)) throw new Error(`Fact id ${id} must be a UUIDv4`);
    if (seen.has(id)) throw new Error(`Duplicate fact ${id}`);
    seen.add(id);
    const region = text(fact.region, `${id}.region`);
    if (!byId.has(region)) throw new Error(`Fact ${id} names unknown region ${region}`);
    if (!TIERS.includes(fact.tier)) throw new Error(`Fact ${id} tier must be one of ${TIERS.join(', ')}`);
    const statement = text(fact.statement, `${id}.statement`);
    // Shown whole on cards and under answer options, never cut off.
    if (statement.length > 100) throw new Error(`Fact ${id} statement is longer than 100 characters`);
    const quote = text(fact.annotation?.text, `${id}.annotation.text`);
    if (quote.length > 400) throw new Error(`Fact ${id} quote is longer than 400 characters`);
    (factOut[region] ??= []).push({
      id,
      statement,
      tier: fact.tier,
      reviewed: fact.reviewed === true,
      attribution: (fact.attributedTo ?? []).map((/** @type {any} */ entity) => text(entity.name, `${id} author`)),
      quote,
      locator: text(fact.annotation?.locator, `${id}.annotation.locator`),
      source: { name: text(fact.artifact?.name, `${id}.artifact.name`), url: url(fact.artifact?.primaryUrl, `${id}.artifact.primaryUrl`) },
      year: Number.isInteger(fact.year) ? fact.year : undefined,
    });
  }

  // Core lines complete "the region that …": lower-case start, no final period.
  /** @type {Record<string, { text: string, reviewed: boolean }>} */
  const coreOut = {};
  for (const entry of core?.core ?? []) {
    const region = text(entry.region, 'core.region');
    if (!byId.has(region)) throw new Error(`Core line for unknown region ${region}`);
    if (coreOut[region]) throw new Error(`Two core lines for ${region}`);
    const line = text(entry.core, `${region} core`);
    if (line.length > CORE_MAX || !/^[a-z]/.test(line) || /[.!]$/.test(line)) {
      throw new Error(`${region} core must start lower-case, end without a period and stay within ${CORE_MAX} characters`);
    }
    coreOut[region] = { text: line, reviewed: entry.reviewed === true };
  }
  return {
    title: text(curriculum.title, 'title'), topic: text(curriculum.topic, 'topic'), groups, core: coreOut, glosses: glossOut, facts: factOut,
  };
}
