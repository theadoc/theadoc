// Validates an authored history lesson and normalizes it into the JSON the
// view reads. Shared by the lesson datasets' derive.mjs and the view's tests.
// See doc/history-maps.md for the format.

const shapes = ['point', 'line', 'polygon'];
const tiers = ['consensus', 'uncertain', 'contested'];
const precisions = ['year', 'decade', 'century'];
const id = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const color = /^#[0-9a-f]{6}$/i;
const year = value => Number.isInteger(value);
const lonLat = value => Array.isArray(value) && value.length === 2
  && Number.isFinite(value[0]) && Number.isFinite(value[1])
  && Math.abs(value[0]) <= 180 && Math.abs(value[1]) <= 90;
/** Longest core line: short enough to sit on the map next to its shape. */
export const CORE_MAX = 60;
const text = value => typeof value === 'string' && value.trim().length > 0;
/** Icons are drawn on a 24×24 grid; a little bleed is fine for round caps. */
export const ICON_GRID = 24;
/** At least this many distractors per "what happened" exercise. */
export const MIN_DISTRACTORS = 3;
const ring = value => Array.isArray(value) && value.length >= 3 && value.every(lonLat);
/** Even-odd containment on raw anchors; enough to catch a hole drawn outside its part. */
const inside = ([x, y], anchors) => {
  let result = false;
  for (let i = 0, j = anchors.length - 1; i < anchors.length; j = i++) {
    const [xi, yi] = anchors[i];
    const [xj, yj] = anchors[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) result = !result;
  }
  return result;
};

/**
 * A polygon keyframe: a ring of anchors (one part named main), or named parts,
 * each a ring or { outer, holes } with named hole rings. Normalized to named
 * parts of { outer, holes? }. Returns a problem as a string.
 * @param {unknown} value
 */
function keyframeParts(value) {
  if (Array.isArray(value)) return ring(value) ? { main: { outer: value } } : 'needs at least three [lon, lat] anchors';
  if (!value || typeof value !== 'object' || !Object.keys(value).length) return 'needs a ring of anchors or named parts';
  const parts = {};
  for (const [name, part] of Object.entries(value)) {
    if (!id.test(name)) return `has an invalid part name ${name}`;
    const { outer, holes } = Array.isArray(part) ? { outer: part, holes: undefined } : (part ?? {});
    if (!Array.isArray(part) && Object.keys(part ?? {}).some(key => key !== 'outer' && key !== 'holes')) return `part ${name} takes only outer and holes`;
    if (!ring(outer)) return `part ${name} needs at least three [lon, lat] anchors`;
    if (holes === undefined) { parts[name] = { outer }; continue; }
    if (!holes || typeof holes !== 'object' || Array.isArray(holes) || !Object.keys(holes).length) return `part ${name} needs named holes`;
    for (const [hole, anchors] of Object.entries(holes)) {
      if (!id.test(hole)) return `part ${name} has an invalid hole name ${hole}`;
      if (!ring(anchors)) return `hole ${name}/${hole} needs at least three [lon, lat] anchors`;
      if (!anchors.every(point => inside(point, outer))) return `hole ${name}/${hole} must lie inside its part`;
    }
    parts[name] = { outer, holes };
  }
  return parts;
}

const coreLine = value => text(value) && value.trim().length <= CORE_MAX && !/[.!]$/.test(value.trim());

/**
 * Icon paths are plain SVG path data: commands and numbers only. Absolute
 * coordinates must stay on the grid; relative moves are trusted.
 * @param {string} d
 */
function validIconPath(d) {
  if (typeof d !== 'string' || !/^[MmLlHhVvCcSsQqTtAaZz0-9\s,.+-]+$/.test(d) || !/^\s*M/i.test(d)) return false;
  for (const [, command, args] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    if (command !== command.toUpperCase() || command === 'Z') continue;
    const numbers = (args.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    // Arcs carry radii and flags; only their end points are coordinates.
    const coordinates = command === 'A' ? numbers.filter((_, i) => i % 7 >= 5) : numbers;
    if (coordinates.some(n => n < -1 || n > ICON_GRID + 1)) return false;
  }
  return true;
}

/** A scholarly work's citation line: "Pow (2017), Deus Mongolorum …, Journal". */
const citation = ({ author, year: published, title, in: venue }) => `${author} (${published}), ${title}${venue ? `, ${venue}` : ''}`;

/**
 * A Wikipedia revision becomes a permanent link, with the live page and an
 * archive as alternatives. A scholarly work gives author, year, title, an
 * optional venue (`in`), an optional `short` name for attributions, and a DOI or an Open Library edition; it is cited
 * directly, so its story keeps a claim ledger (see README).
 */
function source(key, { name, revision, primaryUrl, urls, work }) {
  if (work !== undefined) {
    const { author, year: published, title, doi, openlibrary } = work ?? {};
    if (!text(author) || !year(published) || !text(title)) throw new Error(`Source ${key} needs a work with author, year and title`);
    if (work.in !== undefined && !text(work.in)) throw new Error(`Source ${key} has an empty in`);
    if (work.short !== undefined && !text(work.short)) throw new Error(`Source ${key} has an empty short`);
    if (Object.keys(work).some(field => !['author', 'year', 'title', 'in', 'doi', 'openlibrary', 'short'].includes(field))) throw new Error(`Source ${key} has an unknown work field`);
    if ((doi === undefined) === (openlibrary === undefined)) throw new Error(`Source ${key} needs exactly one of doi or openlibrary`);
    if (doi !== undefined && !/^10\.\d{4,9}\/\S+$/.test(doi)) throw new Error(`Source ${key} has an invalid doi`);
    if (openlibrary !== undefined && !/^OL\d+[MW]$/.test(openlibrary)) throw new Error(`Source ${key} needs an Open Library edition or work id such as OL123M`);
    if (name !== undefined || revision !== undefined || primaryUrl !== undefined) throw new Error(`Source ${key}: a work derives its name and link`);
    return {
      name: citation(work),
      // Debates attribute positions briefly: the family name and year.
      short: `${work.short ?? author.trim().split(/\s+/).at(-1)} ${published}`,
      primaryUrl: doi ? `https://doi.org/${doi}` : `https://openlibrary.org/${openlibrary.endsWith('W') ? 'works' : 'books'}/${openlibrary}`,
      scholarly: true,
      ...(urls ? { urls } : {}),
    };
  }
  if (!text(name)) throw new Error(`Source ${key} needs a name`);
  if (revision) {
    const [title, oldid] = revision;
    if (!text(title) || !Number.isInteger(oldid)) throw new Error(`Source ${key} needs [title, revision id]`);
    const page = `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`;
    return {
      name,
      short: 'Wikipedia',
      primaryUrl: `https://en.wikipedia.org/w/index.php?title=${encodeURIComponent(title)}&oldid=${oldid}`,
      urls: { current: page, archive: `https://web.archive.org/web/2026/${page}` },
    };
  }
  if (typeof primaryUrl !== 'string' || !/^https?:\/\/\S+$/.test(primaryUrl)) throw new Error(`Source ${key} needs a revision or primaryUrl`);
  return { name, short: name.replace(/^Wikipedia: .*/, 'Wikipedia'), primaryUrl, ...(urls ? { urls } : {}) };
}

/** @param {any} raw */
export function normalizeLesson(raw) {
  const fail = message => { throw new Error(`Lesson ${raw?.title ?? ''}: ${message}`); };
  if (!text(raw?.title) || !text(raw.topic)) fail('needs a title and topic');
  const [start, end] = raw.domain ?? [];
  if (!year(start) || !year(end) || start >= end) fail('needs a domain [start, end] in years');
  const layers = raw.layers ?? {};
  if (!Object.values(layers).length || !Object.values(layers).every(text)) fail('needs named layers');

  const sources = {};
  for (const [key, value] of Object.entries(raw.sources ?? {})) {
    if (!id.test(key)) fail(`invalid source id ${key}`);
    sources[key] = source(key, value);
  }
  const names = Object.values(sources).map(item => item.name);
  if (new Set(names).size !== names.length) fail('source names must be unique');
  const knownSources = list => Array.isArray(list) && list.length > 0 && list.every(key => Object.hasOwn(sources, key));

  const rawEntities = raw.entities ?? {};
  const entities = {};
  for (const [key, entity] of Object.entries(rawEntities)) {
    const where = `entity ${key}`;
    if (!id.test(key)) fail(`invalid ${where}`);
    const { shape, label, layer, span, tier } = entity;
    if (!shapes.includes(shape)) fail(`${where} needs a shape of ${shapes.join(', ')}`);
    if (!text(label) || !color.test(entity.color ?? '')) fail(`${where} needs a label and #rrggbb color`);
    if (!Object.hasOwn(layers, layer)) fail(`${where} has unknown layer ${layer}`);
    if (!Array.isArray(span) || !year(span[0]) || !year(span[1]) || span[0] > span[1]) fail(`${where} needs a span [start, end]`);
    if (!tiers.includes(tier)) fail(`${where} needs a tier of ${tiers.join(', ')}`);
    if (!knownSources(entity.sources)) fail(`${where} needs at least one declared source`);
    const normalized = { shape, label, color: entity.color, layer, span, tier, sources: entity.sources };
    if (entity.labelAnchor !== undefined) {
      if (!lonLat(entity.labelAnchor)) fail(`${where} has an invalid labelAnchor`);
      normalized.labelAnchor = entity.labelAnchor;
    }
    if (shape === 'polygon') {
      const frames = Object.entries(entity.keyframes ?? {}).map(([at, value]) => {
        const parts = keyframeParts(value);
        if (!year(Number(at))) fail(`${where} has a keyframe that is not a year`);
        if (typeof parts === 'string') fail(`${where} keyframe ${at} ${parts}`);
        return [Number(at), parts];
      });
      if (!frames.length) fail(`${where} needs keyframes`);
      normalized.keyframes = frames.sort((a, b) => a[0] - b[0]);
      if (entity.splitFrom !== undefined) {
        if (rawEntities[entity.splitFrom]?.shape !== 'polygon' || entity.splitFrom === key) fail(`${where} splits from an unknown polygon`);
        normalized.splitFrom = entity.splitFrom;
      }
    } else if (shape === 'point') {
      if (!lonLat(entity.at) || !(entity.radius > 0)) fail(`${where} needs at [lon, lat] and a radius in km`);
      normalized.at = entity.at;
      normalized.radius = entity.radius;
    } else {
      const path = entity.path;
      if (!Array.isArray(path) || path.length < 2) fail(`${where} needs a path of at least two anchors`);
      for (const anchor of path) {
        if (typeof anchor === 'string' ? rawEntities[anchor]?.shape !== 'point' : !lonLat(anchor)) {
          fail(`${where} has an anchor that is neither [lon, lat] nor a point id`);
        }
      }
      normalized.path = path;
      normalized.directed = entity.directed === true;
    }

    if (entity.practice !== undefined) fail(`${where} uses the old entity practice; exercises now live on stops under ask`);
    entities[key] = normalized;
  }
  const icons = {};
  for (const [key, icon] of Object.entries(raw.icons ?? {})) {
    if (!id.test(key)) fail(`invalid icon id ${key}`);
    const paths = icon?.paths;
    if (!Array.isArray(paths) || !paths.length || !paths.every(validIconPath) || Object.keys(icon).some(field => field !== 'paths')) {
      fail(`icon ${key} needs paths: stroke-only SVG path data on a ${ICON_GRID}×${ICON_GRID} grid`);
    }
    icons[key] = { paths: paths.map(d => d.trim()) };
  }

  const stops = (raw.stops ?? []).map((stop, index) => {
    const where = `stop ${index + 1}`;
    if (!year(stop.time) || stop.time < start || stop.time > end) fail(`${where} needs a time inside the domain`);
    if (!text(stop.title) || !text(stop.text)) fail(`${where} needs a title and text`);
    // The core line is the one thing to tie to the map at this year; the text
    // gives context and `more` holds what only the curious need.
    if (!coreLine(stop.core)) {
      fail(`${where} needs a core line of at most ${CORE_MAX} characters without a final period`);
    }
    if (stop.more !== undefined && !text(stop.more)) fail(`${where} has an empty more`);
    const known = list => Array.isArray(list) && list.length > 0 && list.every(key => Object.hasOwn(entities, key));
    if (!known(stop.focus)) fail(`${where} needs focus entities`);
    for (const key of stop.focus) {
      const [from, to] = entities[key].span;
      if (stop.time < from || stop.time > to) fail(`${where} focuses ${key} outside its span`);
    }
    const camera = stop.camera ?? {};
    if (camera.fit ? !known(camera.fit) : !(lonLat(camera.center) && camera.zoom > 0)) fail(`${where} needs camera fit ids or center and zoom`);
    if (!knownSources(stop.sources)) fail(`${where} needs declared sources`);
    if (!id.test(stop.id ?? '')) fail(`${where} needs a kebab-case id`);
    if (stop.icon !== undefined && !Object.hasOwn(icons, stop.icon)) fail(`${where} uses unknown icon ${stop.icon}`);
    const precision = stop.precision ?? 'year';
    if (!precisions.includes(precision)) fail(`${where} needs a precision of ${precisions.join(', ')}`);
    // A debate sets attributed positions side by side: a question and at
    // least two positions, each citing at least one declared source.
    let debate;
    if (stop.debate !== undefined) {
      const { question, positions } = stop.debate ?? {};
      if (!text(question) || !Array.isArray(positions) || positions.length < 2
          || !positions.every(position => text(position?.view) && knownSources(position.sources))) {
        fail(`${where} needs a debate with a question and at least two positions, each with a view and declared sources`);
      }
      debate = { question: question.trim(), positions: positions.map(({ view, sources: by }) => ({ view: view.trim(), sources: by })) };
    }
    /** @type {{ what?: { distractors: string[] }, place?: { target: string } }} */
    const ask = {};
    for (const [type, options] of Object.entries(stop.ask ?? {})) {
      if (type === 'what') {
        const distractors = options?.distractors;
        if (!Array.isArray(distractors) || distractors.length < MIN_DISTRACTORS || !distractors.every(coreLine)
            || new Set(distractors.map(line => line.trim())).size !== distractors.length || distractors.some(line => line.trim() === stop.core.trim())) {
          fail(`${where} needs at least ${MIN_DISTRACTORS} distinct what distractors written like core lines`);
        }
        ask.what = { distractors: distractors.map(line => line.trim()) };
      } else if (type === 'place') {
        const target = entities[options?.target];
        if (!target) fail(`${where} needs a place target entity`);
        if (target.tier === 'contested') fail(`${where} cannot ask to place the contested ${options.target}`);
        if (stop.time < target.span[0] || stop.time > target.span[1]) fail(`${where} places ${options.target} outside its span`);
        // A sketch is one stroke, so it can outline only one part.
        if (target.keyframes?.some(([, parts]) => Object.keys(parts).length > 1)) fail(`${where} cannot ask to sketch ${options.target}, which has several parts`);
        ask.place = { target: options.target };
      } else {
        fail(`${where} has an unknown exercise ${type}`);
      }
    }
    return {
      id: stop.id, time: stop.time, precision, title: stop.title, core: stop.core.trim(), text: stop.text.trim(),
      ...(stop.more ? { more: stop.more.trim() } : {}), ...(stop.icon ? { icon: stop.icon } : {}), ...(debate ? { debate } : {}),
      focus: stop.focus, camera, sources: stop.sources, ask,
    };
  });
  if (new Set(stops.map(stop => stop.id)).size !== stops.length) fail('stop ids must be unique');
  if (!stops.length) fail('needs stops');
  for (let i = 1; i < stops.length; i++) {
    if (stops[i].time < stops[i - 1].time) fail('stops of this lesson should run forward in time');
  }

  return { title: raw.title, topic: raw.topic, domain: [start, end], reviewed: raw.reviewed === true, layers, sources, icons, entities, stops };
}
