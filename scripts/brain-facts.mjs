// Sources facts and word origins for brain regions, using subscription CLIs.
//
//   node scripts/brain-facts.mjs <facts|glosses|all> [--regions a,b,c] [--limit 25]
//
// Retrieval and checks run in code; models only choose and phrase:
//   facts:   Wikipedia references + Europe PMC (code) → triage (Ollama) → pick (claude -p)
//            → Crossref metadata (code) → draft with verbatim quotes (claude -p)
//            → quote must occur in the abstract (code) → support/scope check (codex exec)
//            → src/datasets/brain-lessons/facts.yml (reviewed: false)
//   glosses: key term (claude -p) → Wiktionary definitions (code) → verbatim meaning (claude -p)
//            → src/datasets/brain-lessons/glosses.yml
// Every stage caches its result in .cache/brain-facts/<stage>/, so a stopped run resumes.
// Reviewed entries are never touched. See doc/brain-atlas.md.
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import { buildLesson } from '../src/views/brain-atlas/lesson.mjs';

const root = new URL('../', import.meta.url);
const lessonDir = new URL('src/datasets/brain-lessons/', root);
const cacheDir = new URL('.cache/brain-facts/', root);
const AGENT = 'theadoc-brain-facts (educational atlas)';
const OLLAMA = process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL ?? 'qwen3.5:9b';
/** A neutral working folder, so the CLIs pick up no project settings or hooks. */
let neutralDir;
const neutral = async () => (neutralDir ??= await mkdtemp(join(tmpdir(), 'brain-facts-')));

const log = (...args) => console.error(...args);
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function cached(stage, input, compute) {
  const dir = new URL(`${stage}/`, cacheDir);
  const file = new URL(`${sha(input)}.json`, dir);
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    const value = await compute();
    await mkdir(dir, { recursive: true });
    await writeFile(file, JSON.stringify(value, null, 1));
    return value;
  }
}

async function getJson(url, tries = 5) {
  for (let i = 0; ; i++) {
    try {
      const response = await fetch(url, { headers: { 'user-agent': AGENT, accept: 'application/json' } });
      if (response.status === 404) return null;
      if (response.status === 429 && i + 1 < tries) {
        // Rate limited: honour Retry-After, or back off.
        await sleep(1000 * (Number(response.headers.get('retry-after')) || 5 * (i + 1)));
        continue;
      }
      if (!response.ok) throw new Error(`${response.status} ${url}`);
      return await response.json();
    } catch (error) {
      if (i + 1 >= tries) throw error;
      await sleep(1500 * (i + 1));
    }
  }
}

async function run(command, args, input) {
  const cwd = await neutral();
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', chunk => { out += chunk; });
    child.stderr.on('data', chunk => { err += chunk; });
    child.on('error', reject);
    child.on('close', code => (code === 0 ? resolve(out) : reject(new Error(`${command} exited ${code}: ${err.slice(-400)}`))));
    child.stdin.end(input);
  });
}

/** claude -p with no tools and a JSON schema; returns the structured output. */
async function claude(prompt, schema) {
  const out = await run('claude', ['-p', '--tools', '', '--no-session-persistence', '--output-format', 'json',
    '--json-schema', JSON.stringify(schema)], prompt);
  const result = JSON.parse(out);
  if (result.is_error || !result.structured_output) throw new Error(`claude: ${result.result ?? 'no structured output'}`);
  return result.structured_output;
}

/** codex exec in a read-only sandbox with an output schema; returns the parsed final message. */
async function codex(prompt, schema) {
  const dir = await mkdtemp(join(await neutral(), 'codex-'));
  const schemaFile = join(dir, 'schema.json');
  const outFile = join(dir, 'out.json');
  await writeFile(schemaFile, JSON.stringify(schema));
  await run('codex', ['exec', '--sandbox', 'read-only', '--skip-git-repo-check', '--output-schema', schemaFile, '-o', outFile, '-'], prompt);
  return JSON.parse(await readFile(outFile, 'utf8'));
}

async function ollama(prompt) {
  const response = await fetch(`${OLLAMA}/api/generate`, {
    method: 'POST',
    body: JSON.stringify({ model: OLLAMA_MODEL, prompt, stream: false, format: 'json', think: false, options: { temperature: 0 } }),
  });
  if (!response.ok) throw new Error(`ollama ${response.status}`);
  return JSON.parse((await response.json()).response);
}

const stripTags = text => String(text ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
/** For quote matching: unify quotes, dashes, spacing and case. */
export const normalize = text => stripTags(text).normalize('NFKC').replace(/[‘’ʼ′]/g, "'").replace(/[“”″]/g, '"')
  .replace(/[‐‑‒–—−]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();
/** A search name from an atlas label: "Insula (Subcentral gyrus …)" → "Insula". */
const searchName = label => label.replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------- facts

async function candidates(region) {
  return cached('candidates', { v: 3, label: region.label }, async () => {
    const name = searchName(region.label);
    const found = new Map();
    const add = (entry, origin) => {
      const abstract = stripTags(entry.abstractText);
      const key = (entry.doi ?? entry.pmid ?? entry.id)?.toLowerCase();
      if (!key || abstract.length < 200 || found.has(key)) return;
      found.set(key, {
        origin, doi: entry.doi ?? null, pmid: entry.pmid ?? null, title: stripTags(entry.title), year: Number(entry.pubYear) || null,
        journal: entry.journalInfo?.journal?.title ?? entry.journalTitle ?? '', authors: entry.authorString ?? '',
        cited: entry.citedByCount ?? 0, abstract,
      });
    };
    // DOIs cited by the region's Wikipedia article.
    const search = await getJson(`https://en.wikipedia.org/w/api.php?action=query&list=search&srlimit=1&format=json&srsearch=${encodeURIComponent(`${name} brain`)}`);
    const title = search?.query?.search?.[0]?.title;
    let wikipedia = null;
    if (title) {
      const page = await getJson(`https://en.wikipedia.org/w/api.php?action=parse&prop=wikitext|revid&format=json&formatversion=2&page=${encodeURIComponent(title)}`);
      const text = page?.parse?.wikitext ?? '';
      wikipedia = { title, revid: page?.parse?.revid ?? null };
      const dois = [...new Set([...text.matchAll(/doi\s*=\s*(10\.\d{4,9}\/[^\s|}]+)/gi)].map(m => m[1].trim()))].slice(0, 40);
      for (let i = 0; i < dois.length; i += 10) {
        const query = dois.slice(i, i + 10).map(d => `DOI:"${d}"`).join(' OR ');
        const res = await getJson(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=25&query=${encodeURIComponent(query)}`);
        for (const entry of res?.resultList?.result ?? []) add(entry, 'wikipedia');
      }
    }
    // The most cited papers on the region, plus the most cited about patients, lesions and
    // stimulation, where many classic findings live. A word stem also catches plurals.
    const words = name.split(' ');
    const stem = words.length === 1 && name.length > 6 ? `${name.slice(0, -2)}*` : `"${name}"`;
    for (const [extra, size] of [['', 25], [' AND (TITLE:patient* OR TITLE:lesion* OR TITLE:stimulation OR TITLE:damage OR TITLE:case)', 15]]) {
      const query = `TITLE:${stem}${extra} AND HAS_ABSTRACT:Y AND SRC:MED`;
      const res = await getJson(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=${size}&sort=CITED%20desc&query=${encodeURIComponent(query)}`);
      for (const entry of res?.resultList?.result ?? []) add(entry, 'europepmc');
    }
    // Most cited first: classic findings tend to be well cited, and triage sees the best candidates.
    return { wikipedia, list: [...found.values()].sort((a, b) => b.cited - a.cited).slice(0, 30) };
  });
}

const SHORTLIST = 14;

async function triage(region, list) {
  if (list.length <= SHORTLIST) return list;
  return cached('triage', { v: 2, label: region.label, ids: list.map(c => c.doi ?? c.pmid) }, async () => {
    const numbered = list.map((c, i) => `${i}. ${c.title} (${c.year}) — ${c.abstract.slice(0, 280)}`).join('\n');
    try {
      const answer = await ollama(`You select papers for a neuroanatomy course. Region: "${region.label}".\n`
        + `Keep at most ${SHORTLIST} papers whose abstract reports a concrete, memorable finding about this region in humans `
        + '(function, a classic case, a disease, a surprising result). Drop purely methodological papers.\n'
        + `Answer as JSON {"keep": [indices]}.\n\n${numbered}`);
      const keep = [...new Set(answer.keep ?? [])].filter(i => Number.isInteger(i) && list[i]).slice(0, SHORTLIST);
      return keep.length >= 5 ? keep.map(i => list[i]) : list.slice(0, SHORTLIST);
    } catch (error) {
      log(`  triage fell back (${error.message})`);
      return list.slice(0, SHORTLIST);
    }
  });
}

const PICK = {
  type: 'object', additionalProperties: false, required: ['picks'],
  properties: { picks: { type: 'array', maxItems: 3, items: { type: 'object', additionalProperties: false, required: ['index', 'reason'],
    properties: { index: { type: 'integer' }, reason: { type: 'string' } } } } },
};
const DRAFT = {
  type: 'object', additionalProperties: false, required: ['claims'],
  properties: { claims: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['index', 'statement', 'quote', 'tier'],
    properties: { index: { type: 'integer' }, statement: { type: 'string', maxLength: 100 }, quote: { type: 'string', maxLength: 380 },
      tier: { enum: ['established', 'single-study'] } } } } },
};
const CHECK = {
  type: 'object', additionalProperties: false, required: ['verdicts'],
  properties: { verdicts: { type: 'array', items: { type: 'object', additionalProperties: false,
    required: ['index', 'supported', 'scope_ok', 'tier', 'problem'],
    properties: { index: { type: 'integer' }, supported: { type: 'boolean' }, scope_ok: { type: 'boolean' },
      tier: { enum: ['established', 'single-study', 'contested'] }, problem: { type: 'string' } } } } },
};

const paper = (c, i) => `[${i}] ${c.title} — ${c.authors} (${c.journal}, ${c.year}; cited ${c.cited} times)\nAbstract: ${c.abstract}`;

async function crossref(doi) {
  if (!doi) return null;
  return cached('crossref', { doi }, async () => {
    const data = await getJson(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
    const m = data?.message;
    if (!m) return null;
    return {
      title: stripTags(m.title?.[0]), journal: m['container-title']?.[0] ?? '',
      year: m.issued?.['date-parts']?.[0]?.[0] ?? null,
      authors: (m.author ?? []).map(a => [a.given, a.family].filter(Boolean).join(' ') || a.name).filter(Boolean),
    };
  });
}

async function factsFor(region) {
  const { list } = await candidates(region);
  if (!list.length) return [];
  const shortlist = await triage(region, list);
  const ids = shortlist.map(c => c.doi ?? c.pmid);
  const picks = await cached('pick', { v: 2, label: region.label, ids }, () => claude(
    `You help write a neuroanatomy course. Learners memorise where the ${region.label} is; a few sourced facts make it memorable.\n`
    + 'From the papers below, pick up to 3 whose abstracts state a concrete, surprising or classic finding about this region '
    + '(what it does, a famous patient or disease, a striking experiment). The finding must be stated in the abstract itself. '
    + 'Favour what a curious non-expert would find striking and remember, and classic, much-cited results; prefer human studies; '
    + 'skip method papers, reviews that only list topics, and findings that are mostly about other regions. '
    + 'Pick different kinds of findings rather than three on one theme.\n\n'
    + shortlist.map(paper).join('\n\n'), PICK));
  const chosen = picks.picks.filter(p => shortlist[p.index]).map(p => shortlist[p.index]);
  if (!chosen.length) return [];
  const drafts = await cached('draft', { v: 3, label: region.label, ids: chosen.map(c => c.doi ?? c.pmid) }, () => claude(
    `Write one learner-facing fact about the ${region.label} for each paper below.\n`
    + '- statement: one short plain sentence (max 100 characters), true as worded, no hype. State the finding directly '
    + '("London taxi drivers have a larger rear hippocampus"), without authors, years or study details: the source is shown separately. '
    + 'Generalise only what the abstract supports; say "in rats" etc. when not human.\n'
    + '- quote: copy one or two sentences VERBATIM from that abstract that support the statement (max 350 characters). Do not change a single character.\n'
    + '- tier: "established" only for textbook knowledge the abstract presents as such, otherwise "single-study".\n'
    + '- index: the paper number.\n\n' + chosen.map(paper).join('\n\n'), DRAFT));
  const verified = drafts.claims.filter(claim => {
    const source = chosen[claim.index];
    const ok = source && normalize(claim.quote).length > 40 && normalize(source.abstract).includes(normalize(claim.quote));
    if (!ok) log(`  dropped: quote not found verbatim (${region.id} #${claim.index})`);
    return ok;
  });
  if (!verified.length) return [];
  const check = await cached('check', { v: 2, label: region.label, claims: verified }, () => codex(
    'You are a careful scientific fact checker for a neuroanatomy course. For each numbered claim, decide from the abstract '
    + '(author names and year may come from the listed metadata):\n'
    + '- supported: does the abstract support the statement exactly as worded?\n'
    + '- scope_ok: does the statement avoid overgeneralising (species, population, correlation vs causation, single study stated as fact)?\n'
    + '- tier: established, single-study, or contested (if the abstract itself signals controversy).\n'
    + '- problem: empty if fine, otherwise one sentence.\n'
    + 'Return one verdict per claim index.\n\n'
    + verified.map(claim => {
      const c = chosen[claim.index];
      return `Claim ${claim.index}: ${claim.statement}\nQuote: ${claim.quote}\nMetadata: ${c.authors} (${c.journal}, ${c.year})\nAbstract: ${c.abstract}`;
    }).join('\n\n'), CHECK));
  const out = [];
  for (const claim of verified) {
    const verdict = check.verdicts.find(v => v.index === claim.index);
    if (!verdict?.supported || !verdict.scope_ok || verdict.tier === 'contested') {
      log(`  dropped by check (${region.id} #${claim.index}): ${verdict?.problem || 'no verdict'}`);
      continue;
    }
    const source = chosen[claim.index];
    const meta = await crossref(source.doi);
    const authors = meta?.authors?.length ? meta.authors : source.authors.replace(/\.$/, '').split(/,\s*/).filter(Boolean);
    out.push({
      region: region.id, statement: claim.statement,
      tier: claim.tier === 'single-study' || verdict.tier === 'single-study' ? 'single-study' : 'established',
      year: meta?.year ?? source.year ?? undefined, doi: source.doi, authors: authors.slice(0, 3),
      artifact: {
        name: meta?.title || source.title,
        primaryUrl: source.doi ? `https://doi.org/${source.doi}` : `https://europepmc.org/article/MED/${source.pmid}`,
        ...(source.pmid ? { urls: { europepmc: `https://europepmc.org/article/MED/${source.pmid}` } } : {}),
      },
      quote: claim.quote,
      check: { by: 'codex', problem: verdict.problem || undefined },
    });
  }
  return out;
}

// ---------------------------------------------------------------- glosses

const TERMS = {
  type: 'object', additionalProperties: false, required: ['terms'],
  properties: { terms: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['region', 'term', 'language', 'skip'],
    properties: { region: { type: 'string' }, term: { type: 'string' }, language: { enum: ['Latin', 'Ancient Greek'] }, skip: { type: 'boolean' } } } } },
};
const MEANINGS = {
  type: 'object', additionalProperties: false, required: ['meanings'],
  properties: { meanings: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['region', 'meaning'],
    properties: { region: { type: 'string' }, meaning: { type: 'string', maxLength: 80 } } } } },
};
const LANG = { Latin: 'la', 'Ancient Greek': 'grc' };

async function glossesFor(regions) {
  const terms = await cached('terms', { v: 1, ids: regions.map(r => r.id) }, () => claude(
    'For each brain region name, give the single Latin or Ancient Greek word whose literal meaning helps a learner remember it '
    + '(Putamen → putamen, Latin; Caudate nucleus → caudatus, Latin; Amygdala → amygdala, Latin; Thalamus → thalamus, Latin). '
    + 'Use the dictionary headword form. Set skip to true when no such word helps (plain English names, positional words only).\n\n'
    + regions.map(r => `${r.id}: ${r.label}`).join('\n'), TERMS));
  const found = [];
  for (const entry of terms.terms) {
    if (entry.skip || !regions.some(r => r.id === entry.region)) continue;
    const defs = await cached('wiktionary', { term: entry.term }, async () => (await sleep(1000), getJson(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(entry.term)}`)));
    const lang = LANG[entry.language];
    const definitions = (defs?.[lang] ?? []).flatMap(d => d.definitions.map(x => stripTags(x.definition))).filter(Boolean).slice(0, 6);
    if (definitions.length) found.push({ ...entry, definitions });
    else log(`  no Wiktionary ${entry.language} entry for ${entry.term}`);
  }
  if (!found.length) return [];
  const meanings = await cached('meanings', { v: 1, found }, () => claude(
    'For each word, choose the sense that explains the brain region\'s name and give a short meaning (max 60 characters) '
    + 'that is copied VERBATIM from one of the listed definitions (an excerpt such as "shell, husk" is fine).\n\n'
    + found.map(f => `${f.region} — ${f.language} "${f.term}":\n${f.definitions.map(d => `  - ${d}`).join('\n')}`).join('\n\n'), MEANINGS));
  const out = [];
  for (const m of meanings.meanings) {
    const f = found.find(x => x.region === m.region);
    const meaning = m.meaning.trim().replace(/[.;]$/, '');
    if (!f || meaning.length < 2 || !f.definitions.some(d => normalize(d).includes(normalize(meaning)))) {
      log(`  dropped gloss for ${m.region}: meaning not found in the definitions`);
      continue;
    }
    out.push({ region: f.region, term: f.term, language: f.language, meaning,
      source: { name: `Wiktionary: ${f.term}`, url: `https://en.wiktionary.org/wiki/${encodeURIComponent(f.term)}#${f.language.replace(' ', '_')}` },
      reviewed: false });
  }
  return out;
}

// ---------------------------------------------------------------- main

function args() {
  const argv = process.argv.slice(2);
  const stage = argv[0];
  if (!['facts', 'glosses', 'all'].includes(stage)) {
    console.error('Usage: node scripts/brain-facts.mjs <facts|glosses|all> [--regions a,b] [--limit 25]');
    process.exit(2);
  }
  const value = flag => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };
  return { stage, regions: value('--regions')?.split(',').filter(Boolean), limit: Number(value('--limit') ?? 25) };
}

async function main() {
  const { stage, regions: only, limit } = args();
  const atlas = JSON.parse(await readFile(new URL('src/datasets/brain-atlas/files/regions.json', root), 'utf8'));
  const read = async name => parse(await readFile(new URL(name, lessonDir), 'utf8'));
  const [curriculum, glossesFile, factsFile] = await Promise.all([read('curriculum.yml'), read('glosses.yml'), read('facts.yml')]);
  const lesson = buildLesson({ curriculum, glosses: glossesFile, facts: factsFile, regions: atlas.regions });
  const byId = new Map(atlas.regions.map(r => [r.id, r]));
  const order = lesson.groups.flatMap(g => g.regions);
  const targets = (only ?? order.slice(0, limit)).map(id => {
    if (!byId.has(id)) throw new Error(`Unknown region ${id}`);
    return byId.get(id);
  });
  log(`${targets.length} regions: ${targets.map(r => r.id).join(', ')}`);

  if (stage === 'facts' || stage === 'all') {
    const existing = factsFile.facts ?? [];
    const keep = existing.filter(f => f.reviewed || !targets.some(r => r.id === f.region));
    const entityIds = new Map(existing.flatMap(f => (f.attributedTo ?? []).map(a => [a.name, a.id])));
    const prior = new Map(existing.map(f => [`${f.region}|${f.doi}`, f]));
    const fresh = [];
    for (const region of targets) {
      log(`facts: ${region.id}`);
      try {
        for (const fact of await factsFor(region)) {
          if (keep.some(f => f.region === fact.region && f.doi === fact.doi)) continue;
          const before = prior.get(`${fact.region}|${fact.doi}`);
          fresh.push({
            id: before?.id ?? randomUUID(), region: fact.region, statement: fact.statement, tier: fact.tier, reviewed: false,
            year: fact.year, doi: fact.doi,
            attributedTo: fact.authors.map(name => {
              if (!entityIds.has(name)) entityIds.set(name, randomUUID());
              return { id: entityIds.get(name), name };
            }),
            artifact: fact.artifact,
            annotation: { id: before?.annotation?.id ?? randomUUID(), text: fact.quote, locator: 'Abstract' },
            check: fact.check,
          });
        }
      } catch (error) {
        log(`  failed: ${error.message}`);
      }
      await writeFacts([...keep, ...fresh]);
    }
    log(`facts: ${fresh.length} new drafts for ${new Set(fresh.map(f => f.region)).size} regions`);
  }

  if (stage === 'glosses' || stage === 'all') {
    const existing = glossesFile.glosses ?? [];
    const keep = existing.filter(g => g.reviewed || !targets.some(r => r.id === g.region));
    const todo = targets.filter(r => !keep.some(g => g.region === r.id));
    const fresh = todo.length ? await glossesFor(todo) : [];
    await writeFile(new URL('glosses.yml', lessonDir), '# Word origins per region, written by scripts/brain-facts.mjs (glosses stage).\n'
      + stringify({ glosses: [...keep, ...fresh] }, { lineWidth: 0 }));
    log(`glosses: ${fresh.length} new drafts`);
  }
}

async function writeFacts(facts) {
  const clean = JSON.parse(JSON.stringify(facts)); // drops undefined fields
  await writeFile(new URL('facts.yml', lessonDir), '# Sourced facts per region, written by scripts/brain-facts.mjs. Entries stay\n'
    + '# reviewed: false until a person has checked them against the source.\n' + stringify({ facts: clean }, { lineWidth: 0 }));
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
