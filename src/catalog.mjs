import { readdirSync, readFileSync, statSync } from 'node:fs';
import { parse } from 'yaml';
import { validateLibraries, viewLibraries } from '../scripts/activity-libraries.mjs';
import { datasetStore, datasets } from '../scripts/datasets.mjs';

const fields = 'order title description tags sizing source sharedScript libraries previewReady previewHash media modelTextures images datasets exercises exerciseModule'.split(' ');
const segment = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function exactFields(value, allowed, what) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Expected a ${what} mapping`);
  for (const field of Object.keys(value)) {
    if (!allowed.includes(field)) throw new Error(`Unknown ${what} field ${field}`);
  }
}

function validateTags(tags) {
  if (!Array.isArray(tags) || tags.length > 32 || tags.some(tag =>
    typeof tag !== 'string' || !tag.trim() || tag.length > 160)) throw new Error('Expected flat text tags');
}

// A slot names the datasets a view can show; the first option is the default.
function datasetSlots(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a datasets mapping');
  return Object.fromEntries(Object.entries(value).map(([name, slot]) => {
    if (!segment.test(name)) throw new Error(`Invalid dataset slot name ${name}`);
    exactFields(slot, ['kind', 'label', 'options'], 'dataset slot');
    if (typeof slot.label !== 'string' || !slot.label.trim()) throw new Error(`Expected a label for dataset slot ${name}`);
    if (!Array.isArray(slot.options) || !slot.options.length || new Set(slot.options).size !== slot.options.length) {
      throw new Error(`Expected unique options for dataset slot ${name}`);
    }
    for (const id of slot.options) {
      const dataset = datasets.get(id);
      if (!dataset) throw new Error(`Unknown dataset ${id} in slot ${name}`);
      if (dataset.kind !== slot.kind) throw new Error(`Dataset ${id} is a ${dataset.kind}, not a ${slot.kind}`);
    }
    return [name, { kind: slot.kind, label: slot.label, options: slot.options }];
  }));
}

export async function loadCatalog(root = new URL('views/', import.meta.url)) {
  const loaded = await Promise.all(readdirSync(root, { withFileTypes: true }).filter(item => item.isDirectory()).map(async ({ name: slug }) => {
    const folder = new URL(slug + '/', root);
    const manifest = new URL('view.yml', folder);
    function requirePath(path, directory = false, base = folder) {
      const url = new URL(path, base);
      const info = statSync(url, { throwIfNoEntry: false });
      if (!(directory ? info?.isDirectory() : info?.isFile())) throw new Error(`Missing ${url.pathname}`);
    }
    try {
      if (!segment.test(slug)) throw new Error('Invalid view folder name');
      const data = parse(readFileSync(manifest, 'utf8'));
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Expected a mapping');
      for (const field of Object.keys(data)) {
        if (!fields.includes(field)) throw new Error(`Unknown manifest field ${field}`);
      }
      for (const field of ['title', 'description']) {
        if (typeof data[field] !== 'string' || !data[field].trim()) throw new Error(`Expected a nonempty ${field}`);
      }
      if ('tags' in data) validateTags(data.tags);
      if ('sizing' in data && data.sizing !== 'viewport') throw new Error('Expected sizing: viewport');
      for (const file of ['activity.html', 'activity.css', 'activity.js']) requirePath(file);
      for (const field of ['media', 'modelTextures', 'images']) {
        if (field in data && typeof data[field] !== 'boolean') throw new Error(`Expected a boolean ${field}`);
      }
      if ('libraries' in data) validateLibraries(data.libraries, viewLibraries);
      const slots = 'datasets' in data ? datasetSlots(data.datasets) : {};
      if ('sharedScript' in data) {
        if (typeof data.sharedScript !== 'string' || !/^src\/[\w-]+\.js$/.test(data.sharedScript)) throw new Error('Invalid sharedScript path');
        requirePath(data.sharedScript, false, new URL('../', import.meta.url));
      }
      const { order, exerciseModule, exercises: authored, datasets: _, ...entry } = data;
      if (order !== undefined && !Number.isFinite(order)) throw new Error('Invalid order');
      if (exerciseModule !== undefined && (exerciseModule !== 'exercises.mjs' || authored !== undefined)) {
        throw new Error('Use either exercises or exerciseModule: exercises.mjs');
      }
      const exercises = exerciseModule
        ? await (await import(new URL(exerciseModule, folder))).default(Object.fromEntries(
          Object.entries(slots).map(([name, slot]) => [name, slot.options.map(id => datasetStore.describe(id))])))
        : (authored ?? []);
      if (!Array.isArray(exercises)) throw new Error('Expected an exercise list');
      const ids = new Set();
      for (const exercise of exercises) {
        exactFields(exercise, ['id', 'title', 'tags', 'dataset'], 'exercise');
        if (typeof exercise.id !== 'string' || !segment.test(exercise.id) || ids.has(exercise.id)
          || typeof exercise.title !== 'string' || !exercise.title.trim()) throw new Error('Invalid exercise id or title');
        ids.add(exercise.id);
        if ('tags' in exercise) validateTags(exercise.tags);
        if (!exercise.dataset) continue;
        exactFields(exercise.dataset, ['slot', 'id'], 'exercise dataset');
        if (!slots[exercise.dataset.slot]?.options.includes(exercise.dataset.id)) {
          throw new Error(`Exercise ${exercise.id} names an undeclared dataset`);
        }
      }
      const preview = statSync(new URL('preview.png', folder), { throwIfNoEntry: false })?.isFile() ?? false;
      return { order: order ?? Infinity, entry: { slug, ...entry, datasets: slots, preview, exercises } };
    } catch (error) {
      throw new Error(`${manifest.pathname}: ${error.message}`, { cause: error });
    }
  }));
  return loaded.sort((a, b) => a.order - b.order || a.entry.slug.localeCompare(b.entry.slug))
    .map(({ entry }) => entry);
}

export const entries = await loadCatalog();
