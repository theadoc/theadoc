// The shared record formats vendored from theadoc-core (vendor/thia-gestalts,
// refreshed by scripts/vendor-gestalts.sh), for tests that check what theadoc
// writes to Olymp against them.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

export const root = new URL('../vendor/thia-gestalts/', import.meta.url);

const json = async url => JSON.parse(await readFile(url, 'utf8'));
const versionNumber = file => Number(file.slice(1, -'.json'.length));

async function schemaFiles(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
    if (entry.isDirectory()) files.push(...await schemaFiles(url));
    else if (/^v\d+\.json$/u.test(entry.name)) files.push({ kind: dir.pathname.split('/').at(-2), file: entry.name, url });
  }
  return files;
}

/** Ajv with every vendored schema, and a validator per record kind at its newest version. */
export async function gestalts() {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  const files = [...await schemaFiles(new URL('common/', root)), ...await schemaFiles(new URL('gestalts/', root))];
  const newest = new Map();
  for (const { kind, file, url } of files) {
    const schema = await json(url);
    ajv.addSchema(schema);
    if (url.pathname.includes('/gestalts/') && !(versionNumber(newest.get(kind)?.file ?? 'v0.json') > versionNumber(file))) {
      newest.set(kind, { file, id: schema.$id });
    }
  }
  /** @returns {string[]} error messages, empty when the record conforms */
  function check(record) {
    const schema = newest.get(record?.kind);
    if (!schema) return [`no vendored schema for kind ${JSON.stringify(record?.kind)}`];
    const validate = ajv.getSchema(schema.id);
    return validate(record) ? [] : validate.errors.map(error => `${error.instancePath || '/'} ${error.message}`);
  }
  return { ajv, check, kinds: [...newest.keys()].sort() };
}

/** The digest scripts/vendor-gestalts.sh records: sha256 over `sha256sum` lines in path order. */
export async function treeDigest() {
  const paths = [];
  async function walk(dir, prefix) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) await walk(new URL(entry.name + '/', dir), `${prefix}${entry.name}/`);
      else paths.push(prefix + entry.name);
    }
  }
  await walk(root, './');
  paths.sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
  const lines = await Promise.all(paths.map(async path =>
    `${createHash('sha256').update(await readFile(new URL(path, root))).digest('hex')}  ${path}\n`));
  return createHash('sha256').update(lines.join('')).digest('hex');
}

export const pin = () => json(new URL('../thia-gestalts.pin.json', root));
