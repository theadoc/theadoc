import { validateInteractionMarkup } from '../src/view-interactions.mjs';
import { Script } from 'node:vm';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import ts from 'typescript';
import { fixActivity } from './activity-codemod.mjs';
import { activityFrame } from './activity-frame.mjs';
import { activityProgram } from './activity-program.mjs';
import { bundleActivity, libraryStyles } from './activity-libraries.mjs';
import { validateTags } from '../src/catalog.mjs';
import { validateSignals } from './signal-manifest.mjs';
import { scanSources, signalProblems } from './signals-graph.mjs';

const common = await readFile(new URL('../src/frame.css', import.meta.url), 'utf8');

export function remaining(deadline, limit = 300_000) {
  const milliseconds = Math.floor(deadline - performance.now());
  if (milliseconds <= 0) throw new Error('Repair time budget expired');
  return Math.min(limit, milliseconds);
}

// The draft is served as its own document in a sandboxed frame, as the site
// embeds a view.html. A sandboxed srcdoc frame crashes the whole browser in
// Chrome 158, whatever the frame contains.
const draftOrigin = 'http://draft.invalid/';

/** Routes a host page and the draft under a private origin. Returns the host page URL. */
async function serveDraft(page, source) {
  const host = `<!doctype html><style>body{margin:0}iframe{display:block;width:100%;height:100dvh;border:0}</style>
    <iframe sandbox="allow-scripts" src="view.html"></iframe>`;
  await page.route(`${draftOrigin}**`, route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: route.request().url() === `${draftOrigin}view.html` ? source : host,
  }));
  return draftOrigin;
}

async function checkBrowser(draft, folder, browser, fixture, checks, diagnostics, deadline) {
  const context = await browser.newContext({
    viewport: { width: 768, height: 464 },
    reducedMotion: 'reduce', serviceWorkers: 'block', offline: true,
  });
  let timer;
  try {
    if (Number.isFinite(deadline)) {
      timer = setTimeout(() => void context.close().catch(() => {}), remaining(deadline));
    }
    const page = await context.newPage();
    page.setDefaultTimeout(remaining(deadline, 3000));
    const errors = new Set();
    page.on('pageerror', error => errors.add(error.message));
    page.on('console', message => {
      if (message.type() === 'error') errors.add(message.text());
    });
    const frame = page.frameLocator('iframe');
    try {
      const source = activityFrame({ common, libraryStyles: await libraryStyles(draft.libraries), ...draft });
      await page.goto(await serveDraft(page, source));
      await frame.locator('body').waitFor();
      await page.locator('iframe').screenshot({ path: join(folder, 'preview.png') });
      if (errors.size) throw new Error([...errors].join('\n'));
      checks.startup = 'pass';
    } catch (error) {
      checks.startup = 'fail';
      diagnostics.push({ stage: 'startup', message: error.message });
      return;
    }
    if (fixture) {
      try {
        await fixture.check(frame, page);
        if (errors.size) throw new Error([...errors].join('\n'));
        checks.fixture = 'pass';
      } catch (error) {
        checks.fixture = 'fail';
        diagnostics.push({ stage: 'fixture', message: error.message });
      }
    }
  } finally {
    clearTimeout(timer);
    await context.close();
  }
}

/** Problems with a draft's tags and signals, and with how its code uses signals. */
export function manifestProblems(draft) {
  const problems = [];
  const tags = draft.tags ?? [];
  try {
    validateTags(tags);
    if (!tags.length) problems.push('Give 3 to 6 tags');
  } catch (error) {
    problems.push(error.message);
  }
  const signals = draft.signals ?? {};
  try {
    if (Object.keys(signals).length) validateSignals(signals);
    problems.push(...signalProblems(scanSources([{ name: 'activity.js', text: draft.code ?? '' }]), signals).map(problem =>
      // Generated drafts declare their topic signal through the header's observes note.
      /does not declare topic/.test(problem) ? 'The script calls observe, so say when and how it scores in observes'
        : /declares namespace topic, but|neither observes nor queries/.test(problem)
          ? 'observes is set, but the script never calls observe: call it on the learner\'s actions or leave observes empty'
          : problem));
  } catch (error) {
    problems.push(error.message);
  }
  return problems;
}

export async function checkDraft(draft, folder, browser, fixture, result, deadline, { codemod = true, manifest: checkManifest = false } = {}) {
  const { checks, diagnostics } = result;
  if (['setup', 'settings'].some(field => field in draft)) {
    try {
      validateInteractionMarkup(draft, draft.markup);
    } catch (error) {
      diagnostics.push(error.message);
      return error.message;
    }
  }
  if (checkManifest) {
    const problems = manifestProblems(draft);
    checks.manifest = problems.length ? 'fail' : 'pass';
    for (const message of problems) diagnostics.push({ stage: 'manifest', message });
  }
  const filename = join(folder, 'activity.js');
  const libraries = draft.libraries ?? [];
  const fixed = codemod && fixActivity({ markup: draft.markup, code: draft.code, libraries }, filename);
  if (fixed) {
    checks.typeErrorsRaw = fixed.before;
    result.codemod = fixed.fixes;
  }
  if (fixed && fixed.code !== draft.code) {
    await writeFile(join(folder, 'activity.raw.js'), draft.code);
    await writeFile(filename, fixed.code);
    draft.code = fixed.code;
  }
  const types = ts.getPreEmitDiagnostics(activityProgram(filename, draft.code, libraries))
    .filter(item => item.category === ts.DiagnosticCategory.Error);
  checks.typeErrors = types.length;
  checks.type = types.length ? 'fail' : 'pass';
  checks.typeCodes = [...new Set(types.map(item => item.code))].sort((a, b) => a - b);
  const format = { getCanonicalFileName: file => file, getCurrentDirectory: () => folder, getNewLine: () => '\n' };
  let code = draft.code;
  try {
    code = await bundleActivity({ filename, source: code, libraries });
    checks.bundle = 'pass';
  } catch (error) {
    checks.bundle = 'fail';
    diagnostics.push({ stage: 'bundle', message: error.message });
  }
  try {
    if (checks.bundle !== 'fail') new Script(code, { filename: 'activity.js' });
    if (checks.bundle !== 'fail') checks.syntax = 'pass';
  } catch (error) {
    checks.syntax = 'fail';
    const location = error.stack.split('\n').slice(0, 3).join('\n');
    diagnostics.push({ stage: 'syntax', message: error.message, location });
  }
  if (checks.syntax === 'pass') {
    await checkBrowser({ ...draft, code }, folder, browser, fixture, checks, diagnostics, deadline);
    checks.browser = checks.startup === 'pass' && checks.fixture !== 'fail' ? 'pass' : 'fail';
  }
  for (const typeCode of checks.typeCodes) {
    const group = types.filter(item => item.code === typeCode);
    diagnostics.push({
      stage: 'type', code: typeCode, count: group.length,
      message: ts.formatDiagnostics(group.slice(0, 2), format).trim(),
    });
  }
  return [
    ...diagnostics.filter(item => item.stage !== 'type').map(item => item.message),
    ts.formatDiagnostics(types, format).trim(),
  ].filter(Boolean).join('\n');
}
