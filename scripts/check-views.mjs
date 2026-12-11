import { readFile } from 'node:fs/promises';
import { validateInteractionMarkup } from '../src/view-interactions.mjs';
import { activityProgram } from './activity-program.mjs';
import { bundleActivity } from './activity-libraries.mjs';
import { Script } from 'node:vm';
import ts from 'typescript';
import { allEntries as entries } from '../src/catalog.mjs';
import { readActivityScript } from './activity-script.mjs';
import { buildGraph, renderMarkdown } from './signals-graph.mjs';


const diagnostics = [];
for (const entry of entries) {
  try {
    validateInteractionMarkup(entry, await readFile(new URL(`../src/views/${entry.slug}/activity.html`, import.meta.url), "utf8"));
  } catch (error) {
    console.error(`${entry.slug}: ${error.message}`);
    process.exitCode = 1;
  }
  const { parts, source } = await readActivityScript(entry);
  const filename = parts.at(-1).file;
  const program = activityProgram(filename, source, entry.libraries);
  if (program.getSyntacticDiagnostics().length === 0) {
    try {
      new Script(await bundleActivity({ filename, source, libraries: entry.libraries ?? [] }), { filename });
    } catch (error) {
      console.error(`${entry.slug} activity script could not be loaded. ${error.message}`);
      process.exitCode = 1;
    }
  }

  for (const diagnostic of ts.getPreEmitDiagnostics(program)) {
    if (diagnostic.file?.fileName !== filename || diagnostic.start === undefined || parts.length === 1) {
      diagnostics.push(diagnostic);
      continue;
    }
    const [shared, activity] = parts;
    const activityStart = shared.source.length + 1;
    const inShared = diagnostic.start < activityStart;
    const part = inShared ? shared : activity;
    diagnostics.push({
      ...diagnostic,
      file: ts.createSourceFile(part.file, part.source, program.getCompilerOptions().target),
      start: inShared ? diagnostic.start : diagnostic.start - activityStart,
    });
  }
}

if (diagnostics.length) {
  console.error(ts.formatDiagnosticsWithColorAndContext(ts.sortAndDeduplicateDiagnostics(diagnostics), {
    getCanonicalFileName: (file) => file,
    getCurrentDirectory: ts.sys.getCurrentDirectory,
    getNewLine: () => '\n',
  }));
  process.exitCode = 1;
}

// Signal declarations must match the code, and the signal graph doc must be current.
const { graph, problems } = await buildGraph();
const doc = await readFile(new URL('../doc/signals-graph.md', import.meta.url), 'utf8').catch(() => '');
if (doc !== renderMarkdown(graph)) problems.push('doc/signals-graph.md is out of date: run npm run signals:graph');
for (const problem of problems) console.error(problem);
if (problems.length) process.exitCode = 1;

if (!process.exitCode) console.log(`Checked ${entries.length} view scripts and ${graph.namespaces.length} signal namespaces.`);
