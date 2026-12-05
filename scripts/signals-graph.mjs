// The signal graph: which views emit and read which signal namespaces, which
// datasets hold values of them, and which topics views share. It is baked
// from the view manifests (`signals`, `tags`), the dataset manifests (`refs`)
// and a scan of view code, and it checks that they agree.
//
//   node scripts/signals-graph.mjs          writes doc/signals-graph.md
//   node scripts/signals-graph.mjs --json   prints the graph as JSON
//   node scripts/signals-graph.mjs --check  fails on problems or a stale doc
//
// See doc/signals.md for what signals are.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import ts from 'typescript';
import { entries } from '../src/catalog.mjs';
import { normalizeRef, topicRef } from '../src/shared/signals.mjs';
import { datasets } from './datasets.mjs';
import { valuesAt } from './signal-manifest.mjs';

const root = new URL('../', import.meta.url);
const docFile = new URL('doc/signals-graph.md', root);
const REF_PREFIX = /^([a-z][a-z0-9-]{0,31}):(?!\/)/u;
const SAMPLES = 5;

/**
 * What a view's code does with signals, found by walking its syntax trees.
 * @param {string} slug
 */
export async function scanView(slug) {
  const folder = new URL(`src/views/${slug}/`, root);
  const files = [];
  for (const name of await readdir(folder)) {
    if (['.js', '.mjs', '.ts'].includes(extname(name))) files.push({ name, text: await readFile(new URL(name, folder), 'utf8') });
  }
  return scanSources(files);
}

/**
 * What the given scripts do with signals, as `scanView` reports it.
 * @param {{ name: string, text: string }[]} files
 */
export function scanSources(files) {
  /** @type {Set<string>} */ const refs = new Set();
  /** @type {Set<string>} */ const queried = new Set();
  const found = { refs, queried, topics: false, dynamic: false, observes: false, queries: false };
  for (const { name, text } of files) {
    const source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
    // Ref literals count only where a ref is expected: inside observe, query
    // or normalizeRef calls, and as the value of a `ref` property.
    /** @param {ts.Node} node @param {boolean} inRef */
    const visit = (node, inRef) => {
      if (inRef && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node))) {
        const match = REF_PREFIX.exec(node.text);
        if (match) refs.add(match[1]);
      }
      // `${language}-word:${…}`: a namespace computed at run time.
      if (inRef && ts.isTemplateExpression(node) && node.head.text === '' && /^[a-z0-9-]*:/u.test(node.templateSpans[0]?.literal.text ?? '')) {
        found.dynamic = true;
      }
      if (ts.isIdentifier(node) && node.text === 'topics' && !ts.isImportSpecifier(node.parent)) found.topics = true;
      let childInRef = inRef || (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === 'ref');
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const [options] = node.arguments;
        const props = options && ts.isObjectLiteralExpression(options) ? options.properties : undefined;
        const prop = (/** @type {string} */ key) => props?.find(p => p.name && ts.isIdentifier(p.name) && p.name.text === key);
        if (['observe', 'query', 'normalizeRef'].includes(node.expression.text)) childInRef = true;
        if (node.expression.text === 'observe') {
          found.observes = true;
          if (!options || (props && !prop('about'))) found.topics = true;
        }
        if (node.expression.text === 'query') {
          found.queries = true;
          const ns = prop('ns');
          const value = ns && ts.isPropertyAssignment(ns) ? ns.initializer : undefined;
          if (value && (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value))) queried.add(value.text);
          else if (value) found.dynamic = true;
        }
      }
      ts.forEachChild(node, child => visit(child, childInRef));
    };
    visit(source, false);
  }
  return found;
}

/** @param {string} a @param {string} b */
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/**
 * Whether two namespaces look like a slip of one another: equal without
 * separators, or one long segment off by a small edit (`wikidat`, `topics`).
 * Short segments such as language codes may differ freely.
 * @param {string} a @param {string} b
 */
export function nearMiss(a, b) {
  if (a === b) return false;
  if (a.replace(/[-_]/gu, '') === b.replace(/[-_]/gu, '')) return true;
  const sa = a.split('-');
  const sb = b.split('-');
  if (sa.length !== sb.length) return false;
  const differing = sa.map((segment, i) => [segment, sb[i]]).filter(([x, y]) => x !== y);
  return differing.length === 1 && Math.max(differing[0][0].length, differing[0][1].length) >= 5
    && distance(differing[0][0], differing[0][1]) <= 2;
}

/**
 * @typedef {{ view: string, title: string, when?: string, use?: string, values?: string }} Use
 * @typedef {{ dataset: string, title: string, file: string, path: string, count: number, samples: string[] }} Holding
 * @typedef {{ ns: string, title: string, values: string[], emitters: Use[], readers: Use[], datasets: Holding[],
 *   overlaps: { a: string, b: string, shared: number }[] }} Namespace
 */

/**
 * Where a view's code and its manifest `signals` disagree.
 * @param {ReturnType<typeof scanSources>} scan
 * @param {{ emits?: { ns: string }[], reads?: { ns: string }[] }} signals
 */
export function signalProblems(scan, signals) {
  const emits = signals.emits ?? [];
  const reads = signals.reads ?? [];
  const problems = [];
  const declared = new Set([...emits, ...reads].map(item => item.ns));
  for (const ns of scan.refs) if (!declared.has(ns)) problems.push(`code uses namespace ${ns}, which view.yml signals does not declare`);
  for (const ns of scan.queried) {
    if (!reads.some(item => item.ns === ns)) problems.push(`code queries namespace ${ns}, which view.yml signals.reads does not declare`);
  }
  if (scan.topics && !emits.some(item => item.ns === 'topic')) problems.push('code reports the view\'s topics, but view.yml signals.emits does not declare topic');
  if (scan.queries && !reads.length) problems.push('code queries signals, but view.yml declares no signals.reads');
  if (!scan.dynamic) {
    for (const ns of declared) {
      const used = scan.refs.has(ns) || scan.queried.has(ns) || (ns === 'topic' && scan.topics);
      if (!used) problems.push(`view.yml declares namespace ${ns}, but the code never uses it`);
    }
  }
  if (declared.size && !scan.observes && !scan.queries) problems.push('view.yml declares signals, but the code neither observes nor queries');
  return problems;
}

/** Bakes the graph and lists what is wrong with it. */
export async function buildGraph() {
  /** @type {string[]} */
  const problems = [];
  /** @type {Map<string, Namespace>} */
  const namespaces = new Map();
  const namespace = (/** @type {string} */ ns) => {
    if (!namespaces.has(ns)) namespaces.set(ns, { ns, title: '', values: [], emitters: [], readers: [], datasets: [], overlaps: [] });
    return /** @type {Namespace} */ (namespaces.get(ns));
  };

  const views = [];
  for (const entry of entries) {
    const signals = /** @type {{ emits?: any[], reads?: any[] }} */ (entry.signals ?? {});
    const emits = signals.emits ?? [];
    const reads = signals.reads ?? [];
    for (const { ns, when, values, title } of emits) {
      namespace(ns).emitters.push({ view: entry.slug, title: entry.title, when, ...(values ? { values } : {}) });
      if (title && !namespace(ns).title) namespace(ns).title = title;
      if (values && !namespace(ns).values.includes(values)) namespace(ns).values.push(values);
    }
    for (const { ns, use } of reads) namespace(ns).readers.push({ view: entry.slug, title: entry.title, use });

    const scan = await scanView(entry.slug);
    problems.push(...signalProblems(scan, signals).map(problem => `src/views/${entry.slug}: ${problem}`));
    views.push({ slug: entry.slug, title: entry.title, tags: entry.tags ?? [], emits: emits.map(item => item.ns), reads: reads.map(item => item.ns) });
  }

  /** @type {Map<string, Map<string, Set<string>>>} ns → dataset → refs */
  const held = new Map();
  for (const dataset of datasets.values()) {
    for (const { ns, file, path } of dataset.refs ?? []) {
      let values;
      try {
        values = valuesAt(JSON.parse(await readFile(new URL(`${dataset.id}/files/${file}`, dataset.root), 'utf8')), path);
      } catch (error) {
        problems.push(`src/datasets/${dataset.id}: cannot read refs ${ns} from ${file}: ${error.message}`);
        continue;
      }
      const refs = new Set(values.map(value => typeof value === 'string' || typeof value === 'number' ? normalizeRef(`${ns}:${value}`) : undefined)
        .filter(ref => ref !== undefined));
      if (!refs.size) problems.push(`src/datasets/${dataset.id}: refs ${ns} at ${file} ${path} found no values`);
      if (!held.has(ns)) held.set(ns, new Map());
      const byDataset = /** @type {Map<string, Set<string>>} */ (held.get(ns));
      const all = new Set([...byDataset.get(dataset.id) ?? [], ...refs]);
      byDataset.set(dataset.id, all);
      const holdings = namespace(ns).datasets;
      const previous = holdings.find(holding => holding.dataset === dataset.id);
      const holding = {
        dataset: dataset.id, title: dataset.title,
        file: previous && previous.file !== file ? `${previous.file}, ${file}` : file,
        path: previous ? `${previous.path}, ${path}` : path,
        count: all.size, samples: [...all].slice(0, SAMPLES).map(ref => ref.slice(ns.length + 1)),
      };
      if (previous) holdings.splice(holdings.indexOf(previous), 1, holding);
      else holdings.push(holding);
    }
  }
  for (const [ns, byDataset] of held) {
    const ids = [...byDataset.keys()].sort();
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = /** @type {Set<string>} */ (byDataset.get(ids[i]));
        const b = /** @type {Set<string>} */ (byDataset.get(ids[j]));
        const shared = [...a].filter(ref => b.has(ref)).length;
        if (shared) namespace(ns).overlaps.push({ a: ids[i], b: ids[j], shared });
      }
    }
  }

  // Topics come from manifest tags rather than from one view's description.
  if (namespaces.has('topic')) {
    namespace('topic').values.unshift('A view\'s manifest tag, reported through the runtime\'s `topics`');
    namespace('topic').title ||= 'Topics';
  }
  const all = [...namespaces.values()].sort((a, b) => a.ns.localeCompare(b.ns));
  for (const item of all) {
    if (item.readers.length && !item.emitters.length) {
      problems.push(`namespace ${item.ns} is read by ${item.readers.map(r => r.view).join(', ')} but no view emits it`);
    }
  }
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      if (nearMiss(all[i].ns, all[j].ns)) problems.push(`namespaces ${all[i].ns} and ${all[j].ns} look like one name spelled two ways; reuse the existing one`);
    }
  }

  // Topics: the manifest tags, as refs, and how often two share a view.
  /** @type {Map<string, { name: string, ref: string, views: string[] }>} */
  const topics = new Map();
  /** @type {Map<string, number>} */
  const pairs = new Map();
  for (const view of views) {
    const refs = [...new Set(view.tags.map(tag => topicRef(tag)).filter(ref => ref !== undefined))].sort();
    view.tags.forEach(tag => {
      const ref = /** @type {string} */ (topicRef(tag));
      const topic = topics.get(ref) ?? { name: tag, ref, views: [] };
      if (!topic.views.includes(view.slug)) topic.views.push(view.slug);
      topics.set(ref, topic);
    });
    for (let i = 0; i < refs.length; i++) for (let j = i + 1; j < refs.length; j++) {
      const key = JSON.stringify([refs[i], refs[j]]);
      pairs.set(key, (pairs.get(key) ?? 0) + 1);
    }
  }
  const cooccurrence = [...pairs].map(([key, views]) => {
    const [a, b] = JSON.parse(key);
    return { a, b, views };
  }).filter(({ views }) => views > 1).sort((x, y) => y.views - x.views || x.a.localeCompare(y.a) || x.b.localeCompare(y.b));

  return {
    graph: {
      namespaces: all, views,
      topics: [...topics.values()].sort((a, b) => b.views.length - a.views.length || a.ref.localeCompare(b.ref)),
      cooccurrence,
    },
    problems,
  };
}

/** @param {string} text */
const cell = text => text.replace(/\|/gu, '\\|').replace(/\n/gu, ' ');

/** The agent- and developer-facing summary. @param {Awaited<ReturnType<typeof buildGraph>>['graph']} graph */
export function renderMarkdown(graph) {
  const lines = [
    '# Signal graph',
    '',
    '<!-- Generated by `npm run signals:graph` from view.yml `signals`, dataset.yml `refs` and view code. Do not edit. -->',
    '',
    'Signal namespaces in use, who emits and reads them, and which datasets hold their values.',
    'Before a view calls `observe` or `query`, reuse a namespace from here where one fits;',
    'add a new one only for a new kind of thing. See [signals.md](signals.md).',
    '',
    '| Namespace | Title | Values | Emitted by | Read by | Datasets |',
    '|---|---|---|---|---|---|',
  ];
  for (const item of graph.namespaces) {
    lines.push(`| \`${item.ns}\` | ${cell(item.title)} | ${cell(item.values.join('; ') || '')} | ${item.emitters.map(e => e.view).join(', ') || '—'} | ${item.readers.map(r => r.view).join(', ') || '—'} | ${item.datasets.map(d => d.dataset).join(', ') || '—'} |`);
  }
  for (const item of graph.namespaces) {
    lines.push('', `## \`${item.ns}\``, '');
    if (item.values.length) lines.push(...item.values.map(value => `Values: ${value}`), '');
    for (const { view, when } of item.emitters) lines.push(`- Emitted by **${view}**: ${when}`);
    for (const { view, use } of item.readers) lines.push(`- Read by **${view}**: ${use}`);
    if (!item.readers.length) lines.push('- No view reads it yet.');
    for (const { dataset, count, file, path, samples } of item.datasets) {
      lines.push(`- Dataset **${dataset}** holds ${count} values (\`${file}\` \`${path}\`), e.g. ${samples.map(s => `\`${s}\``).join(', ')}`);
    }
    for (const { a, b, shared } of item.overlaps) lines.push(`- ${a} and ${b} share ${shared} values`);
  }
  lines.push('', '## Topics', '', 'Views report their manifest `tags` as `topic:` refs. Topics shared by several views:', '');
  for (const topic of graph.topics.filter(topic => topic.views.length > 1)) {
    lines.push(`- \`${topic.ref}\`: ${topic.views.join(', ')}`);
  }
  lines.push('', 'Topics that appear together in more than one view:', '');
  for (const { a, b, views } of graph.cooccurrence) lines.push(`- \`${a}\` with \`${b}\`: ${views} views`);
  return lines.join('\n') + '\n';
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { graph, problems } = await buildGraph();
  const mode = process.argv[2];
  if (mode === '--json') {
    console.log(JSON.stringify({ graph, problems }));
  } else if (mode === '--check') {
    const current = await readFile(docFile, 'utf8').catch(() => '');
    if (current !== renderMarkdown(graph)) problems.push('doc/signals-graph.md is out of date: run npm run signals:graph');
    for (const problem of problems) console.error(problem);
    if (problems.length) process.exitCode = 1;
  } else {
    await writeFile(docFile, renderMarkdown(graph));
    for (const problem of problems) console.error(problem);
    console.log(`Wrote doc/signals-graph.md: ${graph.namespaces.length} namespaces, ${problems.length} problems.`);
    if (problems.length) process.exitCode = 1;
  }
}
