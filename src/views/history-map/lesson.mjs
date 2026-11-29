// Validates an authored history lesson and normalizes it into the JSON the
// view reads. Shared by the lesson datasets' derive.mjs and the view's tests.
// See doc/history-maps.md for the format.

const shapes = ['point', 'line', 'polygon'];
const tiers = ['consensus', 'uncertain', 'contested'];
const practiceTypes = { identify: ['line', 'polygon', 'point'], locate: ['polygon', 'point'], when: shapes, place: ['point'] };
const id = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const color = /^#[0-9a-f]{6}$/i;
const year = value => Number.isInteger(value);
const lonLat = value => Array.isArray(value) && value.length === 2
  && Number.isFinite(value[0]) && Number.isFinite(value[1])
  && Math.abs(value[0]) <= 180 && Math.abs(value[1]) <= 90;
/** Longest core line: short enough to sit on the map next to its shape. */
export const CORE_MAX = 60;
const text = value => typeof value === 'string' && value.trim().length > 0;

/** A Wikipedia revision becomes a permanent link, with the live page and an archive as alternatives. */
function source(key, { name, revision, primaryUrl, urls }) {
  if (!text(name)) throw new Error(`Source ${key} needs a name`);
  if (revision) {
    const [title, oldid] = revision;
    if (!text(title) || !Number.isInteger(oldid)) throw new Error(`Source ${key} needs [title, revision id]`);
    const page = `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`;
    return {
      name,
      primaryUrl: `https://en.wikipedia.org/w/index.php?title=${encodeURIComponent(title)}&oldid=${oldid}`,
      urls: { current: page, archive: `https://web.archive.org/web/2026/${page}` },
    };
  }
  if (typeof primaryUrl !== 'string' || !/^https?:\/\/\S+$/.test(primaryUrl)) throw new Error(`Source ${key} needs a revision or primaryUrl`);
  return { name, primaryUrl, ...(urls ? { urls } : {}) };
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
      const frames = Object.entries(entity.keyframes ?? {}).map(([at, anchors]) => [Number(at), anchors]);
      if (!frames.length || !frames.every(([at, anchors]) => year(at) && Array.isArray(anchors) && anchors.length >= 3 && anchors.every(lonLat))) {
        fail(`${where} needs keyframes of at least three [lon, lat] anchors`);
      }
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

    if (entity.practice !== undefined) {
      if (tier === 'contested') fail(`${where} is contested and cannot be practised`);
      const practice = {};
      for (const [type, options] of Object.entries(entity.practice)) {
        if (!practiceTypes[type]?.includes(shape)) fail(`${where} cannot practise ${type}`);
        if (type === 'identify') {
          const distractors = options?.distractors;
          if (!Array.isArray(distractors) || !distractors.length || new Set(distractors).size !== distractors.length
              || distractors.some(other => other === key || rawEntities[other]?.shape !== shape)) {
            fail(`${where} needs distinct identify distractors of the same shape`);
          }
          practice.identify = { distractors };
        } else if (type === 'when') {
          const { years, tolerance } = options ?? {};
          if (!Array.isArray(years) || !years.length || !years.every(at => year(at) && at >= span[0] && at <= span[1])
              || !(tolerance > 0)) {
            fail(`${where} needs when years inside its span and a tolerance`);
          }
          practice.when = { years, tolerance };
        } else {
          practice[type] = {};
        }
      }
      normalized.practice = practice;
    }
    entities[key] = normalized;
  }
  for (const [key, entity] of Object.entries(entities)) {
    for (const other of entity.practice?.identify?.distractors ?? []) {
      if (!entities[other].practice?.identify) fail(`distractor ${other} of ${key} should be practised too`);
    }
  }

  const stops = (raw.stops ?? []).map((stop, index) => {
    const where = `stop ${index + 1}`;
    if (!year(stop.time) || stop.time < start || stop.time > end) fail(`${where} needs a time inside the domain`);
    if (!text(stop.title) || !text(stop.text)) fail(`${where} needs a title and text`);
    // The core line is the one thing to tie to the map at this year; the text
    // gives context and `more` holds what only the curious need.
    if (!text(stop.core) || stop.core.trim().length > CORE_MAX || /[.!]$/.test(stop.core.trim())) {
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
    return {
      time: stop.time, title: stop.title, core: stop.core.trim(), text: stop.text.trim(),
      ...(stop.more ? { more: stop.more.trim() } : {}), focus: stop.focus, camera, sources: stop.sources,
    };
  });
  if (!stops.length) fail('needs stops');
  for (let i = 1; i < stops.length; i++) {
    if (stops[i].time < stops[i - 1].time) fail('stops of this lesson should run forward in time');
  }

  return { title: raw.title, topic: raw.topic, domain: [start, end], reviewed: raw.reviewed === true, layers, sources, entities, stops };
}
