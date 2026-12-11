import { readdirSync, readFileSync, statSync } from 'node:fs';
import { parse } from 'yaml';
import { validateInteractions } from './view-interactions.mjs';
import { validateLibraries, viewLibraries } from '../scripts/activity-libraries.mjs';
import { datasets } from '../scripts/datasets.mjs';
import { validateSignals } from '../scripts/signal-manifest.mjs';
import { buildsOn, target, validatePlatforms } from './targets.mjs';

const fields = 'order title description tags sizing source libraries previewReady previewHash media modelTextures images datasets setup settings signals platforms requires'.split(' ');
const segment = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function exactFields(value, allowed, what) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Expected a ${what} mapping`);
  for (const field of Object.keys(value)) {
    if (!allowed.includes(field)) throw new Error(`Unknown ${what} field ${field}`);
  }
}

export function validateTags(tags) {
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
      validateInteractions(data);
      if ('tags' in data) validateTags(data.tags);
      if ('signals' in data) validateSignals(data.signals);
      if ('sizing' in data && data.sizing !== 'viewport') throw new Error('Expected sizing: viewport');
      for (const file of ['activity.html', 'activity.css', 'activity.js']) requirePath(file);
      for (const field of ['media', 'modelTextures', 'images']) {
        if (field in data && typeof data[field] !== 'boolean') throw new Error(`Expected a boolean ${field}`);
      }
      if ('libraries' in data) validateLibraries(data.libraries, viewLibraries);
      const slots = 'datasets' in data ? datasetSlots(data.datasets) : {};
      const { order, datasets: _, platforms: __, requires: ___, ...entry } = data;
      const reach = validatePlatforms({ platforms: data.platforms, requires: data.requires });
      if (order !== undefined && !Number.isFinite(order)) throw new Error('Invalid order');
      const isFile = name => statSync(new URL(name, folder), { throwIfNoEntry: false })?.isFile() ?? false;
      const preview = isFile('preview.png');
      const og = isFile('og.png');
      return { order: order ?? Infinity, entry: { slug, ...entry, ...reach, datasets: slots, preview, og } };
    } catch (error) {
      throw new Error(`${manifest.pathname}: ${error.message}`, { cause: error });
    }
  }));
  return loaded.sort((a, b) => a.order - b.order || a.entry.slug.localeCompare(b.entry.slug))
    .map(({ entry }) => entry);
}

/** Every view, whatever the target. */
export const allEntries = await loadCatalog();

/** The views this build's target (THEADOC_TARGET) runs. */
export const entries = allEntries.filter(entry => buildsOn(target, entry));
