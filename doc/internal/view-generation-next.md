# Local view generation: next experiments

Local generation stays free: Ollama on the developer's machine. These are
the next experiments for the runner in
[view-generation.md](view-generation.md). Each has a hypothesis, the arms
to compare and a rough cost. Run them as evaluations, so the results go on
the dashboard.

Time is the main cost. A qwen3.5:4b sample takes under a minute.
`qwen4-q3` writes ~25 tokens/s on an 8 GB laptop GPU, so a draft takes
2–3 minutes. The official `qwen4:35b-a3b` build is the only one with vision
and is 3–10× slower there. Compare arms at the same time budget (`budget`),
not only the same number of calls. Run qwen4 arms alone: see the model
notes in [view-generation.md](view-generation.md#models).

## The models

- **qwen3.5:4b / 9b.** Text only. Their weak points are long replies and
  reading diagnostics.
- **Qwen4-35B-A3B**, the only open-weight Qwen4 so far. It is a
  mixture-of-experts model with 256 experts, 8 of them active per token,
  plus an n-gram embedding table and an MTP head for speculative decoding.
  Its GGUF declares a context of 1,048,576 tokens. Two builds are installed:
  - `qwen4-q3` (Q3_K_M): tools and thinking, no vision projector. It fits
    the free RAM, and generation runs at ~25 tokens/s.
  - `qwen4:35b-a3b` (official Q4_K_M plus a vision projector): it does not
    fit the free RAM and runs at 2–9 tokens/s depending on how much is
    cached.

  Measurements and setup are in `~/SCRIPTS/158_qwen4/README.md`. Outside
  that, published information on Qwen4 is thin. One directory lists
  Qwen4-Max-Preview (Nov 2026) as an API model with a 1M context, vision,
  tools and structured output
  ([llmreference](https://www.llmreference.com/model-family/qwen4)). Simon
  Willison describes Qwen3.8 as an early preview of the Qwen4 architecture
  ([blog](https://simonwillison.net/tags/qwen)). I found no official list of
  open-weight sizes. Recheck before relying on a size or a license.

Tool calling (both builds) and vision (official build only) are what
qwen4 adds to this runner. Experiment 4 needs tools. Experiment 3 needs
vision, and therefore the slow build, unless a vision projector is added to
the Q3 import.

## 1. Generic interaction probes

**Hypothesis:** a custom-brief draft that loads but does nothing gets
caught and repaired, when the runner reports which controls have no
effect.

After startup, click each button and change each input, select and range
once, in the sandboxed frame. Snapshot the text and attributes of
elements with an id, before and after each step, as schule.theadoc's
`preview` does (`../schule.theadoc/src/preview.rs`, `changes()`). Report:

- "clicking #next changed nothing"
- runtime errors raised by a step

Both are text diagnostics, so even 4B models can use them. Report them
as a `probe` check that sits between "starts" and "working"
for custom briefs. Skip setup and settings dialog openers, which are
checked elsewhere.

**Arms:** repair loop with and without probe diagnostics, on custom
briefs. Cost: a few seconds of browser time per attempt. No model
change.

## 2. Repairs per block

**Hypothesis:** asking for only the failing block (usually the JS) makes
repairs faster and stops a repair from breaking a block that worked.

Add a repair rule `block` next to `once`/`loop`. The repair message names
the block to return, and the runner splices it into the best draft. A
type, syntax or bundle diagnostic points to JS. A markup validation
diagnostic points to HTML. Manifest diagnostics point to the JSON header.

**Arms:** `loop` vs `block`, for qwen3.5:4b and qwen4. Measure accepted
rate per minute. With qwen4 at 8–9 tok/s, output tokens are most of the
time.

## 3. Screenshots in repairs (vision)

**Hypothesis:** a vision model fixes layout and drawing faults that text
diagnostics never name, such as overlapping labels, an empty canvas or
a plot off screen.

The runner already writes `preview.png`. Send it as an `images` entry on
the repair message (Ollama `/api/chat`), with "look at the screenshot:
does the activity show what the brief asks?". Combine it with
experiment 1 to send screenshots after the probe steps.

**Arms:** `qwen4:35b-a3b` repair with and without the screenshot, on
fixtures and custom briefs, at a budget of 3600 s. It is slow: start with
one or two fixtures. Check first whether the Q3 build can load the
official vision projector (`mmproj`), which would make this cheap. Hand-review a sample of the drafts, since tiers do not
measure looks.

## 4. The local model drives the tools

**Hypothesis:** at the same time budget, a tool loop beats one-shot plus
repair for a model that can call tools reliably.

Give the model schule.theadoc-style tools through Ollama's native tool
calling (`tools` on `/api/chat`):

- `write_file(path, content)` / `read_file(path)` for the draft's
  `view.yml`, `activity.{html,css,js}`
- `check()`: the existing `checkDraft` diagnostics
- `preview(actions)`: run actions (click, fill, key, drag) and return
  element changes and errors, plus the screenshot for vision models

The loop ends when the model stops calling tools or the budget runs out.
See `../schule.theadoc/src/mcp.rs` for the tool descriptions and
`../schule.theadoc/web/contract.md` for how a contract can teach testing
("try right and typical wrong answers").

**Arms:** `qwen4-q3` tool loop vs `qwen4-q3` `loop` repair, same budget. Try
qwen3.5:9b too: if it handles the loop, it is much faster. Cost: the most
work here. It needs a new attempt type and a way to show a transcript on
the sample page.

## 5. Thinking mode

**Hypothesis:** for qwen4, thinking on the first call raises the
accepted rate enough to pay for its tokens.

Today `think` is off on the first call and on only when the loop
escalates. Add `think: first | escalate | never` to arms.

**Arms:** qwen4 `first` vs `escalate`, accepted rate per minute.

## 6. Usefulness rubric

**Hypothesis:** drafts that load and type-check are often useless to
practise with, and a few cheap checks catch most of those.

`../schule.theadoc/explore/RUBRIC.md` requires:

- a meaningful consequence of the learner's action
- visible givens
- a scene that reflects the state
- a way to continue

It scores agency, diagnostic feedback and learning per minute. Some of
this can be checked automatically:

- an answer changes a `role="status"` element (feedback)
- a next or continue control yields a different case (continuation)
- the drawing changes when the learner acts (a consequence, with
  experiment 1)

The rest becomes a short review form on the sample page. Its notes are
stored with the run, so the rubric itself can be calibrated.

**Arms:** none at first. Score existing runs to see how often
"starts + typed" drafts fail the rubric.

## 7. Views with datasets

**Hypothesis:** the generator can draft practice views over an existing
dataset (sentences, places, flags), which is where much of the site's
growth is.

Today example retrieval skips views with datasets, and the contract does
not mention datasets. A brief would name a dataset kind. The prompt then
gets that kind's item shape from `doc/datasets.md`, plus the
`datasetSession` / `slot` usage from a dataset view. The draft check
loads the dataset offline.

**Arms:** qwen4 with and without a retrieved dataset view as the
example. Needs fixtures that use a small dataset.

## 8. Practice-loop fixtures

**Hypothesis:** the current fixtures (threshold, ROC, Bézier, spring) all
reward one interactive visual. That misses the adaptive practice loops
the site now ships, such as Rounding, Wave reading and Matrix
multiplication.

Add two fixtures with interaction checks for a loop: answer, feedback,
next item, `observe` called with a score (spy on `observe` through
the runtime's message posting).

## 9. Hybrid: fast draft, slow repair

**Hypothesis:** qwen3.5:4b drafts in seconds, and qwen4 fixes what it
got wrong faster than it would write a draft itself.

Allow an arm to name a separate `repairModel`. It builds on per-arm
budgets, and works best with block repairs (experiment 2).

**Arms:** qwen3.5:4b → `qwen4-q3` vs `qwen4-q3` alone, same budget.
Swapping models costs a reload (~25 s) per switch, which may cancel the
gain. Measure that first.

## Order

1 and 2 are cheap and help every model. Run 5 alongside them. 3 and 4
are why qwen4 is interesting, and 4 is the largest piece of work.
6–8 change what counts as a good draft, so start them once 1 is in.
