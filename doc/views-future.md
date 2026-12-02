# Views: future work

Options for how views load datasets and schedule practice, beyond the dataset sessions and shared libraries described in [view-folders.md](view-folders.md). These are considerations, not decisions, roughly in order of value.

## Datasets

- **Declared slot roles.** History Map loads `base` and `reference` as optional context. Sentence Reading filters translation choices using the selected target’s `learners` metadata and loads the pair together. Consider declaring optional context or dataset dependencies in `view.yml` if more views need this behavior, while keeping compatible choices available to learners.
- **brain-atlas on a dataset session.** brain-atlas still loads its two slots directly, once, with no error notice. Both slots have one option, so nothing changes at runtime. Port it when a slot gets a second option. Building the WebGL viewer then has to survive a reload: create it once and give it new data on each load.
- **Offline use.** `loadProblem` already opens a pack file when the data is not reachable. The rest of an offline flow is a way to download the packs a view uses.

## Scheduling

- **A shared deck interface.** world-map, history-map and brain-atlas have the same shape:

  ```js
  items(data) → Item[]
  replay(history, scope) → Progress
  next(items, progress, options) → Item
  ```

  tatoeba-reading does not. It picks sentences but schedules words, so what it shows is not what it reviews. minimal-pairs-practice uses decayed counts per contrast instead of FSRS. A required interface would force both into a model that doesn't fit them. The progress runtime and `theadoc/srs` cover the shared part for now. Revisit when another view is a plain item scheduler, and extract `next` only if three views share the same policy (due first, then unseen, then anything).

## Shared libraries

- **Offer them to view generation.** Generated views now get only the runtime and npm libraries. Offering `theadoc/srs` needs their documentation and examples in the generation prompt. Measure the effect with an eval arm before making it the default.
- **Capture libraries in authoring checks.** See [authoring-check-misses-view-modules.md](internal/issues/authoring-check-misses-view-modules.md). An edit to a library alone does not trigger a check.
- **Assert that built views import nothing.** `check:standalone` could fail on any `import` left in a built `view.html`. Bundling already guarantees it, so this would only turn the guarantee into a check.
- **Watch bundle size.** A library is bundled whole into every view that declares it, minus what esbuild can drop. ts-fsrs is only partly tree-shaken, which is why event filtering is a separate library. Split a library when a view needs only a part that pulls in a heavy dependency.

## Search

- Fold tags from individual exercises into their parent view’s search entry when the views supply those tags. Keep one result per view.
