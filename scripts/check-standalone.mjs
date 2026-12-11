// Checks that views are standalone: each published view.html works with no
// host, a copied view.html works offline with its inline data, and the site
// host only stores what a view may report.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { entries } from '../src/catalog.mjs';
import { activityFrame } from './activity-frame.mjs';
import { bundleActivity } from './activity-libraries.mjs';
import { server } from './serve.mjs';

const root = new URL('../', import.meta.url);
const dist = new URL('dist/', root);
if (!process.argv.includes('--no-build')) {
  execFileSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' });
}

// Software WebGL, so 3D views render the same on machines without a GPU.
const webgl = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: webgl } : { channel: 'chrome', args: webgl });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}/`;
const scratch = await mkdtemp(join(tmpdir(), 'theadoc-standalone-'));
let failures = 0;

async function check(name, run, { expectedErrors } = {}) {
  const context = await browser.newContext({ viewport: { width: 900, height: 700 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [];
  const requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) errors.push(`${message.text()} ${message.location().url}`);
  });
  page.on('request', request => requests.push(request.url()));
  try {
    await run(page, { errors, requests });
    assert.deepEqual(errors.filter(error => !expectedErrors?.test(error) && !/^Permissions policy violation: focus-without-user-activation is not allowed in this document\. .*\/(history-map|world-map|tatoeba-reading|minimal-pairs-practice)\/view\.html$/.test(error)), []);
    console.log(`✔ ${name}`);
  } catch (error) {
    failures++;
    console.error(`✖ ${name}\n  ${error.message.split('\n').join('\n  ')}`);
  } finally {
    await context.close();
  }
}

/** Answers the current world-map question correctly and returns its prompt. */
async function answerWorldMap(frame) {
  const prompt = await frame.locator('#prompt').textContent();
  const buttons = frame.locator('#answers button');
  if (await buttons.first().textContent() === 'I have no idea') {
    await buttons.first().click();
    await frame.locator('path[fill="#3b82f6"]').first().dispatchEvent('click');
  } else {
    await buttons.nth(0).click();
    if (!(await buttons.nth(0).getAttribute('class'))?.includes('correct')) await buttons.nth(1).click();
  }
  await frame.locator('#answers button.correct, path[fill="#22c55e"]').first().waitFor();
  return prompt;
}

const viewFile = slug => join(fileURLToPath(dist), slug, 'view.html');

try {
  // (a) Every view runs as a top-level page, with no host listening.
  for (const { slug, previewReady, previewHash } of entries) {
    await check(`${slug}: view.html runs without a host`, async page => {
      await page.goto(`${origin}${slug}/view.html${previewHash ?? ''}`);
      await page.locator(previewReady ?? 'body').first().waitFor({ timeout: 10_000 });
    });
  }

  await check('view page fills the window and its menu holds the view details', async page => {
    await page.goto(`${origin}rounding/`);
    const frame = await page.locator('#activity iframe').boundingBox();
    const viewport = page.viewportSize();
    assert.deepEqual([frame.x, frame.y, frame.width, frame.height], [0, 0, viewport.width, viewport.height]);
    const open = page.locator('#menu-open');
    const menu = page.locator('#view-menu');
    await open.focus();
    await page.keyboard.press('Enter');
    await menu.waitFor();
    assert.ok(await menu.evaluate(dialog => dialog.contains(document.activeElement)));
    assert.equal(await menu.locator('h2').textContent(), 'Rounding to the nearest tenth');
    assert.ok(await menu.locator('a[href^="../tags/"]').count() > 0);
    assert.match(await menu.textContent(), /Stembridge/);
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'menu-open');
  });

  await check('the credit note stays dismissed once closed', async page => {
    await page.goto(`${origin}history-map/`);
    const note = page.locator('#credit-note');
    await note.waitFor();
    await note.getByRole('button', { name: 'Dismiss credit' }).click();
    await note.waitFor({ state: 'hidden' });
    await page.reload();
    await page.locator('#activity iframe').waitFor();
    assert.equal(await note.isHidden(), true);
  });

  await check('world map retains a user zoom across fullscreen', async page => {
    await page.goto(`${origin}world-map/`);
    const frame = page.frameLocator('#activity iframe');
    await frame.locator('[data-vizint-setup] form button').click();
    const map = frame.locator('#map svg');
    const scale = () => map.evaluate(element => element.__zoom.k);
    await frame.locator('#map svg path').first().waitFor({ state: 'attached' });
    const before = await scale();
    await frame.locator('#zoom-in').click();
    const zoomed = await map.evaluate(async element => {
      const deadline = performance.now() + 5000;
      while (element.__transition && performance.now() < deadline) {
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      if (element.__transition) throw Error('Map zoom did not settle');
      return element.__zoom.k;
    });
    assert.ok(zoomed > before);
    await page.locator('#menu-open').click();
    await page.locator('#fullscreen-toggle').click();
    await page.waitForFunction(() => document.fullscreenElement === document.documentElement);
    assert.equal(await scale(), zoomed);
    await page.locator('#menu-open').click();
    await page.locator('#fullscreen-toggle').click();
    await page.waitForFunction(() => !document.fullscreenElement);
    assert.equal(await scale(), zoomed);
  });

  const typingCopy = join(scratch, 'typing-practice.html');
  await copyFile(viewFile('typing-practice'), typingCopy);
  await check('typing practice: edits, composition, and timing work offline', async (page, { requests }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.addInitScript(() => { Math.random = () => 0; });
    await page.clock.install();
    await page.goto(pathToFileURL(typingCopy).href);
    const input = page.locator('#typing-input');
    const line = () => page.locator('#current .prompt').allTextContents().then(words => words.join(' '));
    const set = (value, isComposing = false) => input.evaluate((field, data) => {
      field.value = data.value;
      field.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: data.isComposing }));
    }, { value, isComposing });
    const first = await line();
    await input.press('z');
    assert.equal(await page.locator('#current .wrong').count(), 1);
    await input.press('Backspace');
    assert.equal(await page.locator('#current .wrong').count(), 0);
    await input.press('z');
    await input.selectText();
    await page.keyboard.insertText(first[0]);
    assert.equal(await page.locator('#current .correct').count(), 1);
    await page.locator('#hints').getByText('TELEX', { exact: true }).click();
    assert.equal(await input.inputValue(), first[0]);
    assert.equal(await page.locator('.word code').count(), 6);

    await input.dispatchEvent('compositionstart');
    await set(first, true);
    assert.equal(await line(), first);
    await input.evaluate((field, value) => {
      field.dispatchEvent(new CompositionEvent('compositionend'));
      field.value = value;
      field.dispatchEvent(new InputEvent('input', { bubbles: true }));
      field.value = 'v';
      field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    }, first.normalize('NFD'));
    await page.clock.runFor(500);
    assert.notEqual(await line(), first);
    assert.equal(await input.inputValue(), 'v');
    assert.equal(await page.locator('#accuracy').textContent(), '100%');

    const second = await line();
    await input.dispatchEvent('compositionstart');
    await set(second, true);
    await set('v', true);
    await input.dispatchEvent('compositionend');
    await page.clock.runFor(500);
    assert.equal(await line(), second);
    await input.dispatchEvent('compositionstart');
    await set('!'.repeat(second.length), true);
    await input.dispatchEvent('compositionend');
    await page.clock.runFor(500);
    assert.notEqual(await line(), second);
    assert.equal(await input.inputValue(), '');
    assert.equal(await page.locator('#accuracy').textContent(), Math.round(first.length * 100 / (first.length + second.length)) + '%');

    await page.clock.runFor(11_000);
    const idleTime = await page.locator('#time').textContent();
    await page.clock.runFor(2000);
    assert.equal(await page.locator('#time').textContent(), idleTime);
    await set('v');
    await page.clock.runFor(1500);
    assert.notEqual(await page.locator('#time').textContent(), idleTime);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const hiddenTime = await page.locator('#time').textContent();
    await page.clock.runFor(1500);
    assert.equal(await page.locator('#time').textContent(), hiddenTime);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    await page.reload();
    assert.equal(await page.locator('#hints input:checked').inputValue(), 'telex');
    assert.deepEqual(requests.filter(url => !url.startsWith('file:')), []);
  });

  await check('site: tag discovery and cross-view signals survive navigation', async page => {
    await page.goto(`${origin}rounding/`);
    await page.locator('#menu-open').click();
    const math = page.getByRole('list', { name: 'Activity tags' }).getByRole('link', { name: 'mathematics' });
    await math.waitFor();
    assert.equal(await page.getByRole('heading', { name: /^(Topics|What this teaches|Questions answered|What you practice|What this checks)$/ }).count(), 0);
    await math.click();
    await page.getByRole('heading', { level: 1, name: 'Mathematics' }).waitFor();
    await page.locator('.tag-grid').first().getByRole('link', { name: 'Rounding to the nearest tenth' }).waitFor();
    await page.goto(`${origin}learn/?q=math`);
    await page.locator('#search-results').getByRole('link', { name: 'Rounding to the nearest tenth' }).waitFor();

    await page.goto(`${origin}learn/?tag=languages`);
    const tprResults = page.locator('#search-results a[href^="../tprboard/"]');
    await tprResults.first().waitFor();
    assert.deepEqual(await tprResults.evaluateAll(links => links.map(link => link.getAttribute('href'))), ['../tprboard/']);

    await page.goto(`${origin}typing-practice/`);
    const frame = page.frameLocator('#activity iframe');
    const input = frame.locator('#typing-input:enabled');
    await input.waitFor();
    const prompts = await frame.locator('#current .prompt').allTextContents();
    await input.fill(prompts.join(' '));
    await page.waitForFunction(async () => {
      try {
        const { readEvents } = await import('/storage.mjs');
        return (await readEvents()).filter(event => event.source === 'theadoc/typing-practice'
          && event.about.some(({ ref }) => ref.startsWith('vie-word:'))).length >= 1;
      } catch {
        return false;
      }
    });

    await page.goto(`${origin}tatoeba-reading/`);
    const embedded = page.frames().find(frame => frame.url().includes('/tatoeba-reading/view.html'));
    const reader = embedded ?? await page.waitForEvent('framenavigated', {
      predicate: frame => frame.url().includes('/tatoeba-reading/view.html'),
    });
    const reply = await reader.evaluate(() => new Promise(resolve => {
      addEventListener('message', function receive(event) {
        if (event.source !== parent || event.data.type !== 'signal-results' || event.data.request !== 9876) return;
        removeEventListener('message', receive);
        resolve(event.data);
      });
      parent.postMessage({ type: 'signals', ns: 'vie-word', request: 9876 }, '*');
    }));
    assert.ok(reply.events.every(event => event.about.some(({ ref }) => ref.startsWith('vie-word:'))));
    assert.ok(prompts.every(prompt => reply.events.some(event => event.source === 'theadoc/typing-practice'
      && event.score !== undefined && event.about.some(({ ref }) => ref === `vie-word:${prompt.normalize('NFC').toLowerCase()}`))));
    // A view cannot record as another: the host stamps the source, and refuses malformed events.
    await reader.evaluate(() => {
      parent.postMessage({ type: 'learn', event: { id: crypto.randomUUID(), about: ['vie-word:xin chào'], score: -1, source: 'theadoc/typing-practice' } }, '*');
      parent.postMessage({ type: 'learn', event: { id: crypto.randomUUID(), about: ['not a ref'] } }, '*');
      parent.postMessage({ type: 'learn', event: { id: crypto.randomUUID(), about: ['vie-word:ăn'], score: 0.5 } }, '*');
    });
    await page.waitForFunction(async () => (await (await import('/storage.mjs')).readEvents())
      .some(event => event.source === 'theadoc/tatoeba-reading' && event.score === -1 && event.about.some(({ ref }) => ref === 'vie-word:xin chào')));
    assert.ok(!(await page.evaluate(async () => (await (await import('/storage.mjs')).readEvents())
      .some(event => event.about.some(({ ref }) => ref.startsWith('not') || ref === 'vie-word:ăn')))));
    await page.goto(`${origin}typing-practice/`);
    await page.frameLocator('#activity iframe').locator('#typing-input:enabled').waitFor();
    assert.equal(await page.frameLocator('#activity iframe').locator('#current .prompt').first().textContent(), 'xin chào');
  });

  await check('sentence reading shows instructions in setup, stages the pair, and offers Resume', async page => {
    await page.goto(`${origin}tatoeba-reading/view.html`);
    const setup = page.locator('[data-vizint-setup]');
    const target = id => setup.locator(`[data-vizint-choices] label:has(input[value="${id}"])`);
    const gloss = setup.locator('#setup-gloss input:checked');
    await setup.waitFor();
    assert.match(await setup.textContent() ?? '', /Easy when you knew every word/);
    assert.deepEqual(await setup.locator('[data-vizint-choices] .theadoc-choice-card').allTextContents(),
      ['Italian', 'Vietnamese', 'Egyptian Arabic']);
    for (const [id, translation] of [['tatoeba-ita', 'eng'], ['tatoeba-vie', 'eng'], ['tatoeba-arz', 'eng']]) {
      await target(id).click();
      assert.equal(await gloss.inputValue(), `tatoeba-gloss-${translation}`);
    }
    await setup.locator('form button').click();
    await page.locator('#sentence:not(:empty)').waitFor();
    const sentence = await page.locator('#sentence').textContent();
    await page.locator('[data-vizint-open-setup]').click();
    await target('tatoeba-vie').click();
    await setup.getByRole('button', { name: 'Cancel' }).click();
    assert.equal(await page.locator('#sentence').textContent(), sentence);
    await page.reload();
    await setup.getByRole('button', { name: 'Resume Egyptian Arabic', exact: true }).click();
    await page.locator('#sentence[lang="arz"]:not(:empty)').waitFor();
  });

  await check('reading desk supports keyboard and narrow touch layouts', async page => {
    await page.goto(`${origin}tatoeba-reading/view.html#target=tatoeba-arz`);
    const sentence = page.locator('#sentence[dir="rtl"]');
    const reveal = page.locator('#reveal');
    const answer = page.locator('#answer');
    await reveal.waitFor();
    assert.ok((await answer.count()) && !(await answer.isVisible()));
    assert.equal(await page.locator('#card').evaluate(card => getComputedStyle(card).gridTemplateColumns.split(' ').length), 2);
    await reveal.focus();
    await page.keyboard.press('Space');
    await answer.waitFor();
    assert.ok(await sentence.evaluate(node => document.activeElement === node));
    assert.equal(await page.locator('#grades button').count(), 4);
    await page.keyboard.press('4');
    await reveal.waitFor();
    await page.waitForFunction(() => document.activeElement?.id === 'reading');

    await page.setViewportSize({ width: 320, height: 640 });
    await reveal.click();
    assert.equal(await page.locator('#card').evaluate(card => getComputedStyle(card).gridTemplateColumns.split(' ').length), 1);
    assert.ok((await sentence.boundingBox()).y < (await answer.boundingBox()).y);
    await page.locator('[data-grade="1"]').click();
    await reveal.waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });

  await check('history map keeps keyboard focus through exploration and practice', async page => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(`${origin}history-map/view.html`);
    await page.locator('[data-vizint-setup] label:has(input[value=hanse])').click();
    await page.getByRole('button', { name: 'Explore story' }).click();
    await page.locator('#pins .pin').first().waitFor();
    const focused = () => page.evaluate(() => document.activeElement.id || document.activeElement.tagName);
    await page.locator('#toolbar [data-vizint-open-setup]').focus();
    for (const expected of ['daily', 'SUMMARY', 'zoom-in', 'zoom-out', 'next', 'SUMMARY', 'time']) {
      await page.keyboard.press('Tab');
      assert.equal(await focused(), expected);
    }
    const slider = page.locator('#time');
    assert.equal(await slider.evaluate(input => getComputedStyle(input).outlineStyle), 'solid');
    await page.keyboard.press('ArrowRight');
    assert.ok(await page.locator('#browse-label').isVisible());
    assert.equal(await page.locator('.pin[aria-current]').count(), 0);
    assert.equal(await slider.getAttribute('aria-valuetext'), await page.locator('#year').textContent());
    await page.locator('#back-to-stop').focus();
    await page.keyboard.press('Enter');
    assert.equal(await focused(), 'time');
    assert.equal(await page.locator('.pin[aria-current=step]').count(), 1);
    const pins = await page.locator('#pins > .pin').evaluateAll(nodes => nodes.map(node => Number(node.dataset.stops.split(' ')[0])));
    assert.deepEqual(pins, [...pins].sort((a, b) => a - b));
    // Narrow the track enough to exercise the clustered-pin disclosures.
    await page.locator('#track').evaluate(track => { track.style.width = '125px'; });
    const cluster = page.locator('#pins > .cluster').first();
    await cluster.focus();
    await page.keyboard.press('Enter');
    const clusterEvent = page.locator('.pin-pop button').first();
    assert.ok(await clusterEvent.evaluate(button => button === document.activeElement));
    assert.equal(await cluster.getAttribute('aria-expanded'), 'true');
    await page.keyboard.press('Escape');
    assert.ok(await cluster.evaluate(button => button === document.activeElement));
    assert.equal(await cluster.getAttribute('aria-expanded'), 'false');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    assert.equal(await cluster.getAttribute('aria-current'), 'step');
    const next = page.locator('#next');
    await next.focus();
    for (let i = 0; i < 30 && await next.isEnabled(); i++) await page.keyboard.press('Enter');
    assert.equal(await focused(), 'prev');
    await page.locator('#practice-toggle').focus();
    await page.keyboard.press('Enter');
    assert.equal(await focused(), 'prompt');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await focused(), 'practice-toggle');
    await page.keyboard.press('Enter');
    assert.equal(await focused(), 'practice-toggle');
  });

  await check('history map highlights a capital whose country was practised, only with modern reference enabled', async page => {
    await page.goto(`${origin}world-map/`);
    const world = page.frameLocator('#activity iframe');
    await world.locator('[data-vizint-setup] form button').click();
    await world.locator('#answers button').first().waitFor();
    await world.locator('body').evaluate(() => {
      parent.postMessage({ type: 'learn', event: { id: crypto.randomUUID(), about: [{ ref: 'wikidata:Q36', label: 'Poland' }], score: 1 } }, '*');
    });
    await page.waitForFunction(async () => (await (await import('/storage.mjs')).readEvents())
      .some(event => event.source === 'theadoc/world-map' && event.about.some(({ ref }) => ref === 'wikidata:Q36')));
    await page.goto(`${origin}history-map/`);
    const history = page.frameLocator('#activity iframe');
    await history.locator('[data-vizint-setup] label:has(input[value=hanse])').click();
    await history.getByRole('button', { name: 'Explore story' }).click();
    await history.locator('#layers summary').click();
    await history.locator('#stop-core').filter({ hasText: 'Henry the Lion rebuilds Lübeck' }).waitFor();
    const warsaw = history.locator('#overlay text').filter({ hasText: /^Warsaw$/ });
    assert.equal(await warsaw.count(), 0);
    const capitals = history.getByRole('checkbox', { name: 'Modern capitals' });
    await capitals.check();
    await warsaw.waitFor({ state: 'attached' });
    assert.equal(await warsaw.evaluate(label => label.style.fontWeight), '700');
    await capitals.uncheck();
    await warsaw.waitFor({ state: 'detached' });
  });

  await check('language settings share an unfilled Vietnamese sketch', async page => {
    const drawing = id => page.locator(`[data-vizint-setup][open] label:has(input[value="${id}"]) svg`);
    const strokes = id => drawing(id).locator('path').evaluateAll(paths => paths.map(path => {
      const style = getComputedStyle(path);
      return { path: path.getAttribute('d'), color: style.stroke, fill: style.fill, width: style.strokeWidth };
    }));
    await page.goto(`${origin}tatoeba-reading/view.html`);
    await drawing('tatoeba-vie').waitFor();
    const vietnamese = await strokes('tatoeba-vie');
    assert.equal(vietnamese.length, 2);
    assert.ok(vietnamese.every(({ fill, width }) => fill === 'none' && width === '2.4px'));
    assert.equal(new Set(vietnamese.map(({ color }) => color)).size, 2);
    await page.goto(`${origin}minimal-pairs-practice/view.html`);
    await drawing('vie-fpt-speech').waitFor();
    assert.deepEqual(await strokes('vie-fpt-speech'), vietnamese);
    assert.notDeepEqual(await strokes('cmn-aishell-speech'), vietnamese);
  });

  await check('world-map: illustrated setup fits mobile and supports arrow-key selection', async page => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`${origin}world-map/view.html`);
    const setup = page.locator('[data-vizint-setup][open]');
    const world = setup.locator('input[value=world-countries]');
    await world.focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await setup.locator('input:checked').inputValue(), 'africa-countries');
    assert.equal(await setup.locator('.theadoc-choice-card svg').count(), 2);
    assert.ok(await setup.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth));
    await setup.locator('button[type=submit]').first().click();
    await page.locator('#answers button').first().waitFor();
  });

  // (b) A copied view.html works offline from its inline dataset.
  const copy = join(scratch, 'world-map.html');
  await copyFile(viewFile('world-map'), copy);
  await check('world-map: a copied view.html works offline on its inline dataset', async (page, { requests }) => {
    await page.goto(`${pathToFileURL(copy).href}#map=africa-countries`);
    await page.locator('#answers button').first().waitFor();
    assert.equal(await page.locator('[data-vizint-setup] input:checked').inputValue(), 'africa-countries');
    await answerWorldMap(page);
    const network = requests.filter(url => !/^(file|data|blob):/.test(url));
    assert.deepEqual(network, [], 'no network requests');
  });

  // (c) Without its remote data, the copy says so, and the pack file opens it.
  const packs = (await import('node:fs')).readdirSync(new URL('datasets/', dist));
  const pack = name => join(fileURLToPath(dist), 'datasets', packs.find(file => file.startsWith(name + '.')));
  await check('world-map: a copied view.html asks for data it cannot reach, and opens its pack file', async page => {
    await page.goto(pathToFileURL(copy).href);
    await page.locator('[data-vizint-setup] form button').click();
    await page.locator('[data-vizint-setup] .theadoc-problem').waitFor();
    await page.locator('.theadoc-problem input[type="file"]').setInputFiles(pack('world-countries'));
    await page.locator('#answers button').first().waitFor();
  }, { expectedErrors: /file:\/\/.*\.vzpk|net::ERR_FAILED/ });
  const flagsCopy = join(scratch, 'flags-practice.html');
  await copyFile(viewFile('flags-practice'), flagsCopy);
  await check('flags-practice: an offline copy opens its matching pack', async page => {
    await page.goto(pathToFileURL(flagsCopy).href);
    await page.locator('.theadoc-problem input[type="file"]').setInputFiles(pack('world-flags'));
    await page.locator('#answers button:enabled').first().waitFor();
    assert.ok(await page.locator('.flag img').evaluate(image => image.naturalWidth > 0));
  }, { expectedErrors: /file:\/\/.*\.vzpk|net::ERR_FAILED/ });

  await check('flags-practice: only the first choice counts and history survives reload', async page => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.addInitScript(() => { Math.random = () => 0; });
    await page.goto(`${origin}flags-practice/`);
    const frame = page.frameLocator('#activity iframe');
    const buttons = frame.locator('#answers button');
    await buttons.first().waitFor();
    assert.equal(await buttons.first().textContent(), 'Andorra');
    await buttons.nth(1).press('Enter');
    assert.equal(await frame.locator('#answers .wrong').count(), 1);
    await buttons.first().press('Enter');
    await frame.locator('#answers button:enabled').first().waitFor();
    assert.notEqual(await buttons.first().textContent(), 'Andorra');
    const events = await page.evaluate(async () => (await import('/storage.mjs')).readEvents()
      .then(all => all.filter(event => event.source === 'theadoc/flags-practice')));
    assert.equal(events.length, 1);
    assert.deepEqual([events[0].score, events[0].data], [-1, { country: 'AD' }]);
    await page.reload();
    await frame.locator('#answers button:enabled').first().waitFor();
    assert.notEqual(await buttons.first().textContent(), 'Andorra');
  });

  await check('tprboard: setup starts a textured board and remembers the language', async page => {
    await page.goto(`${origin}tprboard/view.html`);
    await page.locator('#setup[open]').waitFor();
    assert.equal(await page.locator('#setup [data-vizint-choices] input[type=radio]').count(), 6);
    await page.locator('#setup label:has(input[value="tprboard-fra"])').click();
    await page.locator('#start').click();
    await page.locator('#game[data-ready]').waitFor();
    await page.locator('#replay:enabled').waitFor();
    assert.equal(await page.locator('#prompt').getAttribute('lang'), 'fr');
    await page.reload();
    const resume = page.getByRole('button', { name: 'Resume French', exact: true });
    const change = page.getByRole('button', { name: 'Change', exact: true });
    await resume.waitFor();
    assert.notEqual(await resume.evaluate(button => getComputedStyle(button).backgroundColor),
      await change.evaluate(button => getComputedStyle(button).backgroundColor));
    await resume.click();
    await page.locator('#game[data-ready]').waitFor();
    assert.equal(await page.locator('#setup[open]').count(), 0);
    await page.locator('#language-button').click();
    await page.locator('#setup label:has(input[value="tprboard-arb"])').click();
    await page.locator('#start').click();
    await page.locator('#game[data-ready] #prompt[lang="ar"]').waitFor();
  });

  await check('tprboard: hosted setup selects and remembers a language on mobile', async page => {
    await page.setViewportSize({ width: 390, height: 740 });
    await page.goto(`${origin}tprboard/`);
    const frame = page.frameLocator('#activity iframe');
    const setup = frame.locator('#setup[open]');
    await setup.waitFor();
    assert.equal(await setup.locator('.theadoc-choice-card svg').count(), 6);
    assert.ok(await setup.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth));
    await frame.locator('#setup label:has(input[value="tprboard-vie"])').click();
    await frame.locator('#start').click();
    await frame.locator('#game[data-ready] #prompt[lang="vi"]').waitFor();
    await page.reload();
    await frame.getByRole('button', { name: 'Change', exact: true }).click();
    assert.equal(await setup.locator('input:checked').inputValue(), 'tprboard-vie');
    await frame.locator('#start').click();
    await frame.locator('#game[data-ready] #prompt[lang="vi"]').waitFor();
    await frame.locator('#replay:enabled').waitFor();
  }, {
    // Chrome can block the dialog's initial autofocus in the sandboxed iframe.
    expectedErrors: /^Permissions policy violation: focus-without-user-activation is not allowed in this document\. .*\/tprboard\/view\.html$/,
  });
  await check('tprboard: a real drag completes a round and updates the streak', async page => {
    // Always pick the last candidate and leave the shuffled board cells in order.
    await page.addInitScript(() => {
      const random = Math.random;
      Math.random = () => .999 + random() / 1000;
    });
    await page.goto(`${origin}tprboard/view.html#language=tprboard-fra`);
    await page.locator('#game[data-ready]').waitFor();
    const canvas = await page.locator('#board canvas').boundingBox();
    assert.ok(canvas);
    const { PerspectiveCamera, Vector3 } = await import('three');
    const aspect = canvas.width / canvas.height;
    const camera = new PerspectiveCamera(45, aspect, .1, 100);
    camera.position.set(0, 18, 15);
    camera.rotation.set(-.98, 0, 0);
    camera.zoom = Math.min(1, aspect / .85);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const point = (x, y, z) => {
      const projected = new Vector3(x, y, z).project(camera);
      return [canvas.x + (1 + projected.x) * canvas.width / 2, canvas.y + (1 - projected.y) * canvas.height / 2];
    };
    const source = point(-4, .75, -4);
    const destination = point(0, 0, -4);
    const count = page.locator('#streak-count');
    const dragUntil = async (from, to, done) => {
      for (const dy of [0, -8, 8, -16, 16]) {
        await page.mouse.move(from[0], from[1] + dy);
        await page.mouse.down();
        await page.mouse.move(...to);
        await page.mouse.up();
        if (await done()) return;
      }
      assert.fail('Drag did not reach the expected outcome');
    };
    await dragUntil(source, destination, async () => await count.textContent() === '1');
    const learned = await page.evaluate(() => JSON.parse(localStorage.getItem('vizint/tprboard/learning/fra')));
    assert.equal(learned.progress.lastOutcome, 'correct');
    assert.equal(learned.sentences.length, 1);
    await page.reload();
    await page.locator('#game[data-ready]').waitFor();
    assert.equal(await count.textContent(), '1');
    await dragUntil(point(0, .75, -4), point(-4, 0, -4), async () => await count.textContent() === '0');
    await dragUntil(source, destination, () => page.locator('#prompt.success').isVisible());
    const retried = await page.evaluate(() => JSON.parse(localStorage.getItem('vizint/tprboard/learning/fra')));
    assert.equal(retried.progress.lastOutcome, 'wrong');
  });
  await check('tprboard: a copied view recovers from local pack files', async page => {
    const copied = join(scratch, 'tprboard.html');
    await copyFile(viewFile('tprboard'), copied);
    await page.goto(`${pathToFileURL(copied).href}#language=tprboard-fra`);
    const file = page.locator('[data-vizint-setup] input[type=file]');
    for (let i = 0; i < 2; i++) {
      await file.waitFor();
      const label = (await file.locator('..').textContent()).trim();
      const missing = page.getByLabel(label, { exact: true });
      await missing.setInputFiles(pack(label.includes('Board models') ? 'tprboard-models' : 'tprboard-fra'));
      await missing.waitFor({ state: 'detached' });
    }
    await page.locator('#game[data-ready]').waitFor();
    await page.locator('#replay:enabled').waitFor();
  }, { expectedErrors: /file:\/\/.*\.vzpk|net::ERR_FAILED|URL scheme "file" is not supported/ });
  const html = await readFile(viewFile('world-map'), 'utf8');
  const context = JSON.parse(/<script type="application\/json" id="theadoc-view">(.*?)<\/script>/s.exec(html)[1]);
  const harness = join(scratch, 'harness.html');
  const filename = join(scratch, 'harness.js');
  await writeFile(harness, activityFrame({
    title: 'Harness', common: '', styles: '', markup: '<input type="file">', context,
    code: await bundleActivity({ filename, libraries: [], source: `import { slot } from 'theadoc';
const map = slot('map');
document.querySelector('input').onchange = async ({ target }) => {
  try {
    const pack = await map.loadFile(target.files[0]);
    const countries = await pack.json('countries.json');
    document.body.dataset.result = pack.id + ' ' + map.current + ' ' + Object.keys(countries).length;
  } catch (error) {
    document.body.dataset.result = 'error ' + error.code;
  }
};` }),
  }));
  await check('world-map: slot.loadFile opens a pack file and rejects others', async page => {
    await page.goto(pathToFileURL(harness).href);
    await page.locator('input').setInputFiles(pack('vie-fpt-speech'));
    await page.locator('body[data-result]').waitFor();
    assert.equal(await page.locator('body').getAttribute('data-result'), 'error integrity');
    await page.locator('input').setInputFiles(pack('world-countries'));
    await page.waitForFunction(() => document.body.dataset.result?.startsWith('world-countries'));
    assert.match(await page.locator('body').getAttribute('data-result'), /^world-countries world-countries \d{3}$/);
  });

  await check('site: the host scopes history by view and ignores invalid or duplicate events', async page => {
    await page.goto(`${origin}world-map/`);
    const frame = page.frameLocator('#activity iframe');
    await frame.locator('[data-vizint-setup] form button').click();
    await frame.locator('#answers button').first().waitFor();
    await answerWorldMap(frame);
    const view = page.frames().find(item => item.url().includes('view.html'));
    await view.evaluate(() => {
      const id = crypto.randomUUID();
      parent.postMessage({ type: 'learn', event: { id: 'invalid', about: ['topic:x'], data: {} } }, '*');
      parent.postMessage({ type: 'learn', event: { id, about: ['topic:x'], source: 'theadoc/rounding', data: { marker: true } } }, '*');
      parent.postMessage({ type: 'learn', event: { id, about: ['topic:x'], data: { marker: false } } }, '*');
    });
    const read = async () => page.evaluate(async () => {
      const events = await (await import('/storage.mjs')).readEvents();
      return { world: events.filter(event => event.source === 'theadoc/world-map'), rounding: events.filter(event => event.source === 'theadoc/rounding') };
    });
    await page.waitForFunction(async () => (await (await import('/storage.mjs')).readEvents()).some(event => event.data?.marker !== undefined));
    await page.waitForTimeout(300);
    const records = await read();
    assert.equal(records.world.filter(record => record.data?.marker !== undefined).length, 1);
    assert.ok(records.world.some(record => record.data?.marker === true));
    assert.ok(records.world.some(record => record.score !== undefined), 'the answer itself was recorded');
    assert.deepEqual(records.rounding, []);
  });
} finally {
  server.close();
  await browser.close();
  await rm(scratch, { recursive: true, force: true });
}

if (failures) process.exitCode = 1;
