# View folders

Add each activity under `src/views/<slug>/` with `activity.html`, `activity.css`, `activity.js`, and `view.yml`. The folder name becomes the published slug. Keep shared code outside this directory.

## Standalone views

A view is one self-contained HTML file. The build publishes it as `<slug>/view.html`, and the site embeds exactly that file. A view does all of its own learning logic: it generates questions, grades answers, schedules practice and shows feedback. It must work when opened on its own, in any iframe, or as a copied file. A host can listen to it, but a view never waits for one.

`activity.js` may import:

- the `theadoc` runtime,
- the packages declared in `libraries` (`d3`, `three`, `katex`, `ts-fsrs`),
- shared libraries declared in `libraries`, such as `theadoc/srs` (see [Shared libraries](#shared-libraries)),
- modules inside its own folder, such as `./scheduler.mjs` or `./projection.ts`.

The build bundles all of these into the page, so a built `view.html` stays one self-contained file. `npm run check:views` type-checks the activity and everything it imports.

## Shared libraries

Code that several views need, but that is not part of the runtime's contract with a host, lives in `src/lib/<name>/` and is imported as `theadoc/<name>`. A view declares it in `libraries` like a package:

```yaml
libraries: [d3, theadoc/srs]
```

- `scripts/activity-libraries.mjs` registers each library with a summary and the packages it `requires`. `package.json` exports it as `theadoc/<name>`, so Node tests import it by the same name.
- A library may import the runtime, files in its own folder and its required packages. It may not import view code or other folders.
- Add a library only once two views need the same code. Keep the rest in the view.
- Shared libraries are offered to checked-in views, not to view generation.
- A library that rebuilds learner state from history, like `theadoc/srs`, changes every learner's schedule when it changes. Pin its behaviour with tests on fixed histories, as `scripts/replay.test.mjs` does.

- `theadoc/srs`: `review` and `PASS` update FSRS cards from attempt scores, `isDue` and `retrievability` read them.

## Progress and tags

`progress.append(data)` stores a JSON object owned by the view. For example, World Map stores the country code, review mode, and score. `progress.read()` returns this view’s entries as `{ id, at, data }`, sorted by time and ID. Use `await historyReady()` before replaying a hosted view. Standalone views use local storage where available and in-memory progress otherwise.

`rememberTags(tags, { signal, weight })` sends plain-text labels to the learner’s shared pool. `await recentTags({ signal, limit })` returns scored labels from other views. See [Tag discovery and recent activity](learning-search.md). Cross-references should affect presentation or selection. The view owns review evidence and scoring.

`state.get(key)` and `state.set(key, value)` keep preferences. The host scopes progress and preferences to the current view and profile. Olymp sync uses theadoc’s own keys. Guest progress starts in a fresh IndexedDB store.

## Manifest

A manifest requires a `title` and one-sentence `description`. Add plain-text `tags` for search and browsing:

```yaml
title: Rounding to the nearest tenth
description: Use the hundredths digit to choose the value rounded to one decimal place.
tags: [mathematics, arithmetic, rounding]
```

Use `order` for homepage placement, `media: true` for audio and video from blob URLs, and `modelTextures: true` for views that decode embedded glTF textures from blob URLs.

## Datasets

Heavy static data lives in datasets, not in views. See `doc/datasets.md`. A view declares slots, each a choice between datasets of one kind:

```yaml
datasets:
  map:
    kind: country-map
    label: Map
    options: [world-countries, africa-countries]
```

The first option is the default. A URL fragment such as `view.html#map=africa-countries` selects a dataset directly, and the learner's last choice is remembered. `datasetPicker('map')` returns the standard selector, which also shows the dataset's source and license.

A view loads its datasets through one session:

```js
datasetSession({
  slots: { lesson: 'required', base: 'optional' },
  async load({ lesson, base }, signal) { return parse(lesson, base); },
  start(data, scoped, signal) { apply(data); scoped.get('stop'); },
  scope: data => data.language,           // optional, default: the first slot's dataset id
  onStatus(status) { /* loading, ready, or error: show loadProblem(status, 'Could not load the lesson.') */ },
});
```

- The session loads at once, and again whenever one of its slots changes. Create it once the view is ready to start.
- `load` turns packs into the view's data, and must not change the view. Only the latest load reaches `start`, which applies the data in one step. A failed optional slot arrives as `undefined`.
- `start` and the session's `signal` property get an `AbortSignal` that aborts when another load begins. Check it after any await or timer that outlives a load.
- `scoped` keeps state per dataset, stored as `<key>/<scope>`, for example `placement/ita`. Use it for anything that belongs to one dataset, such as progress in a lesson.
- `loadProblem` shows what went wrong and a retry button. When the data is not reachable from here, it also offers to open the pack file.

`slot(name)` stays available for slots the session does not load, such as a slot whose dataset follows from another one.

## Checks

- `npm run check:views` validates manifests and activity scripts.
- `npm run check:standalone` builds the site. It then checks that every `view.html` runs without a host and that a copied view works offline on its inline data. It also checks that the site host isolates progress by view and rejects invalid messages.

Planned and considered changes to dataset loading, scheduling and shared libraries are in [views-future.md](views-future.md).


## Viewport sizing

The site shows every view in the full browser window. Content views use ordinary document flow; the frame centres them, at most 56rem wide, and they scroll when taller than the window.

Use `sizing: viewport` for maps, boards, and other layouts that fill the window. Size the stage to its available space, observe the drawing container when rendering depends on pixel dimensions, and preserve learner state as the viewport changes. Both modes also run standalone.

The site floats its menu button over the view's top-left corner. Viewport views keep controls out of that corner by offsetting them with `var(--theadoc-menu-clearance)` from the shared frame CSS; content views get that room on narrow screens automatically.

## Setup, help, and settings

Declare all three fields in every view manifest. Use `setup: screen` when learners choose the material or complete a prerequisite before entry. Use `howTo: inline` for instructions in the setup dialog or beside an activity with no setup. Views without setup can also use `howTo: panel` for reopenable help. Use `settings: inline` or `settings: panel` for preferences learners can change during an activity. Declare `none` for each surface the view does not need.

Write instructions as one plain-text `<p data-vizint-how-to-inline>`. In setup, put it directly below the heading so it stays visible alongside both Resume and Start. If an illustration helps explain the controls, put a PNG in the view folder and set `data-vizint-illustration="guide.png"` on the paragraph. Optionally add `data-vizint-annotation="guide.svg"` for arrows or labels. Match the SVG viewBox to the PNG dimensions and include any essential guidance in the paragraph. The build embeds both assets in the standalone view.

Mark inline settings with `data-vizint-settings-inline`. For dialogs use `data-vizint-setup`, `data-vizint-how-to` or `data-vizint-settings` with a corresponding `data-vizint-open-*` button. Triggers reference the dialog ID through `aria-controls`. Provide a submit action in setup. A help dialog contains an `h2`, the marked paragraph, and a `data-vizint-close` button. Use `activityPanel` for reopenable help and `datasetSetup` for a staged dataset picker.

Give returning learners a Resume action, and preserve explicit dataset links. Preview capture can use `previewHash` to show the running activity. Test the fresh setup separately.

### Illustrated settings

For a dataset setup dialog, put a `<fieldset data-vizint-choices>` with a
visible `<legend>` inside the form. `datasetSetup` fills it with illustrated
radios. Add artwork keyed by dataset ID in
[`src/runtime/choice-drawings.js`](../src/runtime/choice-drawings.js).
For another setting, import `illustratedChoice` from `theadoc` and pass a
fieldset and options with `id`, `title`, and `drawing`. Set the returned
control's `value` to the initial selection and listen for `change` on the
fieldset. When rebuilding dependent options with `setOptions`, set their
selection again.

Draw SVG strokes on a 48 × 48 square. Leave roughly 5 units of
padding and aim for at most 24 drawing commands. The component applies a
2.4-unit stroke with rounded caps and joins. Pick one recognizable feature
that distinguishes each option and check the whole group together at the
rendered size of 36 CSS pixels, including at a narrow viewport. The visible
titles name the native radios, so the SVGs are decorative. The component
uses compact rows for groups of more than six options. Supply `drawing` as
a path string or as a list of `{ path, color }` strokes. Use the same stroke
width throughout and keep every shape unfilled. Suggest flags with a few
slightly curved lines or a distinctive symbol in the flag's colors.
