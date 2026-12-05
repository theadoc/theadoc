# Tatoeba reading: spike findings and design

Sentence Reading asks learners to choose a target and a compatible translation language before practice. Help includes an example card that can be tried without recording progress. This document records the corpus spike and the design behind the view.

The spike ran outside this repository in `~/SCRIPTS/152_tatoeba_tests` against the Tatoeba export of 2026-11-28. It covered three pairs, each written as target language → learner language. They were chosen for volume, sparseness and a middle case:

- Italian → English
- Egyptian Arabic (`arz`) → German
- Vietnamese → English

## The flow

1. The view shows a sentence in the target language. The learner translates it in their head and reveals the answer.
2. On reveal, the learner taps the words they did not know. Then they self-grade the sentence: missed, partly or got it.
3. The next sentence is chosen so that it has at most one unknown flemma where possible, and so that flemmas that are due come back.

A flemma is a lemma with the part of speech ignored. The learner model is one FSRS card per flemma. The spike prototype ran this flow end to end in a terminal and wrote gestalt-shaped events.

## Data

The exports used:

- sentences with owners
- links
- sentences with audio
- tags
- user languages
- reviews

Quirks to handle:

- **Links:** stored in both directions. About 30k point to deleted sentences.
- **Audio:** 67k recordings point to deleted sentences.
- **`user_languages.csv`:** free-text details contain escaped newlines, so the broken continuation lines must be skipped.
- **One contributor owns 85% of all Italian sentences,** many of them generated from templates such as "(Non) va a costruire [building] in [country]". This distorts corpus frequencies and floods the sentence pool. "Owned by a native speaker" carries no information for Italian.
- **Most Italian sentences were translated only into English.** Requiring at least two translation languages is the strongest thinning rule for large languages.
- **Pivot translations drift.** Target → English → learner language is the only route for most `arz` → German pairs. One result: "How are you (m.) today?" came back as "Wie geht's ihm heute?" ("How is he today?"). The reveal should prefer direct translations and mark pivot ones.

## Results per pair

| | Italian | Egyptian Arabic | Vietnamese |
|---|---|---|---|
| Sentences | 996,358 | 1,603 | 33,327 |
| With a translation into the learner language | 656,492 | 946 (92 direct, 854 via English) | 22,189 |
| After thinning | 124,320 | 946 | 22,189 |
| Flemmas in the usable sentences | 10,140 (thinned) | ~1,300 | 9,731 |
| i+1 progression holds up to | > 3,000 known flemmas | ~250 | ~1,000–2,000 |
| Adapter | Stanza | CAMeL Tools (Egyptian BERT + CALIMA-EGY) | underthesea |

The i+1 measure assumes a learner who knows the K most frequent flemmas. It counts how many of the next 500 flemmas appear as the single unknown word in at least 3 usable sentences.

- **Italian:** 497 of 500 at K = 3,000.
- **Vietnamese:** 411 at K = 500, 192 at K = 2,000, and 0 at K = 5,000.
- **Egyptian Arabic:** 7 at K = 250 and 0 from K = 500.

A language like Egyptian Arabic needs a different mode, for example the whole small corpus with glosses for extra unknown words. Lowering the threshold would not fix it.

Thinned Italian pack sizes, before splitting into entries:

- target pack (sentences, token flemma ids): 10.6 MB raw, 3.5 MB gzip
- English gloss pack: 6.1 MB raw, 2.1 MB gzip

## Lemmatization

Each language is handled by an adapter per tool, not code per language. All adapters write one token table: `sid, idx, form, lemma, upos, flemma`. Every later stage reads only this table.

- **Stanza** works well for Italian, at about 1,000 sentences/s on the GPU.
- **Stanza's Arabic model is wrong for Egyptian.** It tags dialect words as `X`, reads the demonstrative ده as a verb and gives wrong pronoun lemmas.
  - CAMeL's Egyptian model handles the `b-` present prefix, clitics and dialect function words.
  - 5.6% of tokens get no analysis: names, plus dialect words missing from CALIMA.
  - Flemmas normalize alef, alef maksura and ta marbuta.
- **Stanza's Vietnamese model splits inside syllables** ("tròn" → `trò | n.`). underthesea segments correctly. Both merge a name with the next word ("tom thích").
- **Names are a problem in every language.** A shared rule that marks a token as a name when its aligned translation token is a proper noun would replace per-adapter fixes.

## Frequency

The rank from the Tatoeba corpus itself is biased by templates: *costruire* came out at rank 21.

- **Large languages:** use `wordfreq` word lists, lemmatized without context through the same adapter. *costruire* drops to Zipf 5.2, below *casa* at 5.9. Counting lemmas in a raw corpus such as OpenSubtitles with the same pipeline would be better. `wordfreq` is CC BY-SA.
- **Sparse languages:** project through English. Align target sentences to their English translations with SimAlign (XLM-R). Each open-class target flemma takes the median English Zipf of the content words it aligns to.
  - Checked against the Italian list: rank correlation 0.68, mean absolute error 0.37 Zipf (1,284 flemmas seen at least 3 times).
  - Function words have no good English counterpart, so they need the corpus-internal count.

## Worth learning

There are 700 gold labels from one person: memorize, engage or drop. Italian has 350 (84 memorize), Egyptian Arabic 200 (34) and Vietnamese 150 (41). The findings:

- **Drop is rare** (2–4%), so thinning covers it and no drop classifier is needed.
- **Cheap sentence features predict "memorize" well.** These are length, the frequency of the rarest open-class word, corpus-internal frequency, number of translation languages, names and audio. Cross-validated AUC: 0.78–0.84.
- **The cheap model transfers to new languages.** Trained only on the other two languages, it reaches AUC 0.80 for Egyptian Arabic, 0.84 for Italian and 0.82 for Vietnamese, the same as with each language's own labels. New languages need no gold labels.
- **An LLM with four 0–3 scores was no better than chance for Italian** (AUC 0.50). A revised prompt does better:
  - one 0–10 score plus a 3-way label
  - gold examples, a strict definition of "memorize"
  - qwen3.5:9b
- **The two signals do different jobs:**
  - Across all sentences, the cheap model ranks better. On a random Vietnamese sample: cheap 0.80, LLM 0.66.
  - Inside the cheap model's top 300, the cheap model stops separating good from merely short sentences: 0.54 for Italian, 0.63 for Vietnamese. The LLM still separates them: 0.71 and 0.73.
  - The LLM needs no examples in the target language. Vietnamese got only Italian and Egyptian Arabic examples.

The pipeline therefore has two stages:

1. Score all thinned sentences with the cheap model, which takes seconds.
2. Run the LLM on the top few thousand, which become the "memorize" shortlist. At 0.85 s per sentence on an 8 GB laptop GPU, 5,000 sentences take about 70 minutes per language. The LLM score sets the final order of the shortlist.

Everything else that passes thinning forms the "engage" pool. Top-k precision is about 0.65–0.7. That is good enough to order a flow, but not for a hand-curated list.

The gold labels include no naturalness or translation-quality flags. These remain unmeasured.

## Learner model and events

The view replays its own progress, so the model must run in the browser:

- one `ts-fsrs` card per flemma
- retrievability as the probability that the learner knows it
- a prior from frequency rank and a placement level for flemmas not yet seen

Each review stores its language, sentence ID, self-grade, and the sentence's flemmas. The model infers from the grade which words were likely unknown. Older events with hand-marked word scores still replay: a marked unknown word scores zero and other words score one.

Each grade is also reported as [learning signals](signals.md): the view's topics scored by the grade, and every word as a `<lang>-word:` ref (`vie-word`, `ita-word`, `arz-word`) scored by one minus the chance that it made the difference. When picking a sentence, words that other views saw the learner struggle with nudge it up a little (`HINT` in `scheduler.mjs`). Typing practice reads and writes `vie-word` the same way.

The product of flemma retrievabilities caps the predicted chance of understanding a sentence with one new word at that word's probability, which is about 0.4. That conflicts with an i+1 target near 85–90%. "All words known" and "understood" need separate predictions, calibrated from logs. The prototype keeps predictions in a side log.

## Pipeline for theadoc

- **Location:** `scripts/tatoeba/` as a locked uv project, like `scripts/cms/`. It writes into `src/datasets/<id>/files/`.
- **Adapters:** each runs as its own locked project in a separate step and writes Parquet.
  - camel-tools pins `transformers` 4.43.
  - CALIMA-EGY is GPL v2.
  - Keeping adapters apart also keeps licence obligations within one step.
- **Languages are configuration rows:** an adapter, normalization tables per script, frequency strategies (`corpus:<source>`, `project:eng`, `internal`), and thresholds. Expected size: 1–1.5k lines of core code plus 50–150 lines per adapter.
- **Rebuilds:** Tatoeba overwrites its exports weekly. A manifest records the dump date and the SHA-256 of each input, and the pipeline refuses to run on a mismatch. Parses and LLM labels are versioned intermediates, recorded with model and prompt hash, not recomputed on every build.
- **Per-language check:**
  - an automatic report: share of unanalysed tokens, flemmas per 1k tokens, the i+1 depth measure, and agreement between two adapters where two exist
  - a short keypress spot check of about 100 lemmas, only for languages close to shipping
- **Packs:**
  - one pack per target language: sentences, token flemma ids, frequency and scores, and ids of linked translations
  - one gloss pack per learner language, keyed by sentence id
  - entries split by frequency band, so the view loads only what it schedules
  - the view has two dataset slots: target and learner language

## Decisions

1. **Flemma keys.** Word keys are NFC-normalized. The datasets write them in display form, with spaces between Vietnamese syllables, which is also the value of their signal refs. `tatoeba alias` links keys across parses. Unkeyable forms are treated as free tokens.
2. **Thresholds per flow.** Decided as the default rule in `scripts/tatoeba/core/tatoeba/report.py`, which a language row can override:
   - `i+1` when the depth at K = 500 is at least 200 of 500
   - otherwise `small-corpus` with at least 500 usable sentences
   - otherwise no dataset

   Small-corpus mode orders the whole corpus by worth and fewest unknown words, and shows word glosses on tap.
3. **Licences.** Settled from the licence files of the installed tools. This is a reasoned position, not legal advice.

   | Input | Licence | Shipped | Not shipped |
   |---|---|---|---|
   | Tatoeba sentences and translations | CC BY 2.0 FR | text, credited per sentence to its owner with a link | — |
   | Tatoeba audio | per recording | nothing; used only as a build-time feature | audio |
   | CAMeL Tools, Egyptian BERT | MIT | — | — |
   | CALIMA-EGY database | GPL v2 | the analyser's output for attested tokens only: normalized lemma and coarse UPOS. Program output is not covered unless it copies a substantial part of the program. | the database (installed by `camel_data`, never committed), its glosses, analyses, stems, diacritized forms, any lemma not attested in the corpus |
   | Stanza, underthesea | Apache 2.0 | lemma and UPOS output | model files |
   | wordfreq data | CC BY-SA 4.0 | ranks, only in `freq.json`, under CC BY-SA 4.0 with credit | ranks mixed into files under another licence |
   | SimAlign / XLM-R | MIT | English words aligned from Tatoeba's own translations, as glosses | — |

   `pack.py` pins the shape of every shipped row, and its tests check it. The weakest point is "output is not covered". It holds for single attested lemmas and would not hold for glosses or analyses.

## Implementation

- **Pipeline:** `scripts/tatoeba/`.
  - `core/` is the locked uv project with the `tatoeba` command (see its `--help`).
  - `adapters/{stanza,underthesea,camel,align}` are separate locked projects, pinned to Python 3.12.
  - Generated intermediates live in `work/`, which is ignored by git.
  - Gold labels, cached LLM labels, aliases and per-language reports are committed under `core/`.
- **Per language:** `tatoeba pairs`, `parse`, `freq`, `score`, `label`, `report`, `pack`. Running `fetch` and `ingest` once per dump comes first.
- **Datasets:**
  - `tatoeba-<lang>` (kind `tatoeba-target`): `flemmas.json`, `freq.json`, `aliases.json`, and `bands/band-NN.json` by rarest word
    - In i+1 mode, each word that a sentence would introduce as new keeps at most its 25 best sentences, ranked by LLM score, then by cheap score (`MAX_PER_WORD` in `pack.py`). The words that come up most often would otherwise fill the first bands: uncapped, Italian band 0 held 56k sentences (about 11 MB to start). Capped, it holds 12k (0.9 MB of sentences plus 1.2 MB of translations).
    - The word order blends the corpus's own Zipf with the external estimate (see `freq.py`). External frequency alone left too few i+1 sentences for Vietnamese.
  - `tatoeba-gloss-<learner>` (kind `tatoeba-gloss`): translations per target language and band
- **View:** `src/views/tatoeba-reading/`.
  - `learner.mjs`: FSRS per flemma, with a rank prior around a placement level
  - `scheduler.mjs`: i+1 and small-corpus picking, with separate "all known" and "understood" predictions
  - `activity.js`
  - Predictions go to a capped side log in view state for later calibration.

## Not covered by the spike

- Lemma frequency from a raw corpus instead of `wordfreq`.
- The shared names rule.
- German separable verbs, which need the dependency parse that the spike skipped.
- Naturalness and translation-quality labels.
- Calibrating "understood" against "all words known" from real sessions.
