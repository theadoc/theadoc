# Views: future work

Options for how views load datasets and schedule practice, beyond the dataset sessions and shared libraries described in [view-folders.md](view-folders.md). These are considerations, not decisions, roughly in order of value.

## Datasets

- **Declared slot roles.** Some slots are context for another slot, and code is the only place that says so:
  - history-map loads `base` and `reference` as optional context. Its picker shows only `lesson`.
  - tatoeba-reading's `gloss` follows the language: `load()` calls `glosses.select(…)` from the language's `meta.learners`, and the view hides the gloss picker's label. The remembered `slot:gloss` choice is overwritten every time. A learner can't choose German for Italian even if both translations exist.

  A role in `view.yml` would let the runtime and picker handle both cases:

  ```yaml
  datasets:
    target: { kind: tatoeba-target, role: primary }
    gloss:  { kind: tatoeba-gloss, role: derived, follows: target, match: meta.learners }
    base:   { kind: physical-map, role: context, optional: true }
  ```

  The session would then load context slots as optional and pick derived slots by themselves, and the picker would know what to show. This changes the view.yml schema, `check:views` and `datasetPicker`. Do it when a third case appears, or when a language gets translations into two learner languages.
- **Where learning lives.** world-map shares one fact per country across all its maps. The other views keep facts per dataset. Only `content.mjs` says which. A `learning: shared | per-dataset` field per slot would let `check:views` confirm that content, scheduling and exercise links agree. It would also explain why world-map's exercise links can't open a particular map: its exercises are per mode, not per map.
- **brain-atlas on a dataset session.** brain-atlas still loads its two slots directly, once, with no error notice. Both slots have one option, so nothing changes at runtime. Port it when a slot gets a second option. Building the WebGL viewer then has to survive a reload: create it once and give it new data on each load.
- **Offline use.** `loadProblem` already opens a pack file when the data is not reachable. The rest of an offline flow is a way to download the packs a view uses.

## Scheduling

- **A shared deck interface.** world-map, history-map and brain-atlas have the same shape:

  ```js
  items(data) → Item[]
  replay(history, scope) → Progress
  next(items, progress, options) → Item
  ```

  tatoeba-reading does not. It picks sentences but schedules words, so what it shows is not what it reviews. minimal-pairs-practice uses decayed counts per contrast instead of FSRS. A required interface would force both into a model that doesn't fit them. `vizint/events` and `vizint/srs` cover the shared part for now. Revisit when another view is a plain item scheduler, and extract `next` only if three views share the same policy (due first, then unseen, then anything).
- **Learning event filtering in the runtime.** `history()` could take the filter that `learningEvents` takes. That would make the filter part of the runtime's contract with every host. Keep it in a library until a host needs it too.

## Shared libraries

- **Offer them to view generation.** Generated views now get only the runtime and npm libraries. Offering `vizint/events` and `vizint/srs` needs their documentation and examples in the generation prompt. Measure the effect with an eval arm before making it the default.
- **Capture libraries in authoring checks.** See [authoring-check-misses-view-modules.md](internal/issues/authoring-check-misses-view-modules.md). An edit to a library alone does not trigger a check.
- **Assert that built views import nothing.** `check:standalone` could fail on any `import` left in a built `view.html`. Bundling already guarantees it, so this would only turn the guarantee into a check.
- **Watch bundle size.** A library is bundled whole into every view that declares it, minus what esbuild can drop. ts-fsrs is only partly tree-shaken, which is why event filtering is a separate library. Split a library when a view needs only a part that pulls in a heavy dependency.
