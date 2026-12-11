# View folders

Add each activity under `src/views/<slug>/` with `activity.html`, `activity.css`, `activity.js`, and `view.yml`. The folder name becomes the published slug. Keep shared code outside this directory.

## Standalone views

A view is one self-contained HTML file. The build publishes it as `<slug>/view.html`, and the site embeds exactly that file. A view does all of its own learning logic: it generates questions, grades answers, schedules practice and shows feedback. It must work when opened on its own, in any iframe, or as a copied file. A host can listen to it, but a view never waits for one.

`activity.js` may import:

- the `theadoc` runtime,
- the packages declared in `libraries` (`d3`, `three`, `katex`, `ts-fsrs`); with `three`, also its addons under `three/examples/jsm/`,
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

- `theadoc/globe`: `distanceKm`, `angle` and `EARTH_KM` for great circles; `createBaseMap` loads a `physical-map` dataset's layers as the zoom needs them and draws them on an orthographic globe in a canvas.
- `theadoc/srs`: `review` updates FSRS cards from learning event scores (-2, -1, 1, 2 as Again, Hard, Good, Easy), `isDue` and `retrievability` read them. `theadoc/srs/cards` schedules theadoc-core cards from their events, for the cards page.
- `theadoc/daily`: a daily challenge, one short round per calendar day that is the same for everyone, so friends can compare. `today()` gives the day's number and key, `seeded(key)` a deterministic random to build the round from (never from the learner's history), `shareButton(shareText(...))` shares the result with a link that opens the daily (`#daily`, plus the datasets it depends on). Per-item learning events stay as usual with `daily: number` added to their `data`, so a daily counts as practice. A finished daily records one event with `data: { daily: { number, score, max, seconds, cells } }`, which `playedDaily` finds to allow one attempt per day.

## Learning events

`learn({ about, score, data })` records what the learner did with which things as a theadoc-core learning event: refs such as `topic:rounding` or `wikidata:Q36`, an integer score when assessed (-1/1 for wrong/right, -2/-1/1/2 for again/hard/good/easy), and a small JSON `data` object only the view reads back. For example, World Map records the country's ref and topics, its score, and the country code and review mode as data. `history()` returns this view's events, sorted by time and ID; the view replays them for its own scheduling. Use `await historyReady()` before replaying a hosted view. Standalone views keep events in local storage where available and in memory otherwise.

`await query({ ns })` returns summaries of other views' and apps' events. Declare what a view records and reads in the manifest's `signals`. See [Learning signals](signals.md) and the namespaces in use in [signals-graph.md](signals-graph.md). Other views' events should affect presentation or selection only; the view owns its scoring.

Local view generation gives models a short version of these rules in `scripts/view-generation-contract.md`. Update it when the runtime or the manifest changes.

`suggestNote(text)` opens the host's note dialog prefilled with `text`, for example after a wrong answer. The learner can also add a note from the menu at any time. The host saves a note only when the learner confirms; it links the note to the view through an artifact named `theadoc: <title>`. Standalone views have no notes, and `suggestNote` returns false.

`state.get(key)` and `state.set(key, value)` keep preferences. The host scopes history and preferences to the current view and profile. Guest learning events start in a fresh IndexedDB store.

## Manifest

A manifest requires a `title` and one-sentence `description`. Add plain-text `tags` for search and browsing:

```yaml
title: Rounding to the nearest tenth
description: Use the hundredths digit to choose the value rounded to one decimal place.
tags: [mathematics, arithmetic, rounding]
```

Use `order` to place a view among others in catalog order, as in the front page's tag rows, `media: true` for audio and video from blob URLs, and `modelTextures: true` for views that decode embedded glTF textures from blob URLs.

The front page's rows come from the views. `src/home.yml` only orders the kinds of row: tag rows, and the New and Recently updated rows from git history (see `scripts/home-rows.mjs`). Every tag has a page at `tags/<slug>/` with its views, views that are probably related by their other tags, and the tags that go with it (see `scripts/tags.mjs`). A tag carried by at least three views gets a front-page row unless its views nearly repeat a larger tag's; the front page shows six of those rows, drawn at random and weighted by size and by the tags of views the learner opened lately. Tags are therefore the only way to group views: tag a view with what it is about, so that it lands on the right pages, and not to place it on the front page.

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
- `npm run check:standalone` builds the site. It then checks that every `view.html` runs without a host and that a copied view works offline on its inline data. It also checks that the site host isolates history by view and rejects invalid messages.

Planned and considered changes to dataset loading, scheduling and shared libraries are in [views-future.md](views-future.md).


## Viewport sizing

The site shows every view in the full browser window. Content views use ordinary document flow; the frame centres them, at most 56rem wide, and they scroll when taller than the window.

Use `sizing: viewport` for maps, boards, and other layouts that fill the window. Size the stage to its available space, observe the drawing container when rendering depends on pixel dimensions, and preserve learner state as the viewport changes. Both modes also run standalone.

The site floats its menu button over the view's top-left corner. Viewport views keep controls out of that corner by offsetting them with `var(--theadoc-menu-clearance)` from the shared frame CSS; content views get that room on narrow screens automatically.

The site's notices (the source credit on a first visit, a failed save) float over the bottom edge for a while. While one shows, `var(--theadoc-notice-clearance)` holds how far up it reaches (0 otherwise); viewport views with controls along the bottom add it to their offset so those controls move up out of the way.

## Setup, settings, and instructions

Declare both fields in every view manifest. Use `setup: screen` when learners choose the material or complete a prerequisite before entry. Use `settings: inline` or `settings: panel` for preferences learners can change during an activity. Declare `none` for each surface the view does not need.

Mark inline settings with `data-vizint-settings-inline`. For dialogs use `data-vizint-setup` or `data-vizint-settings` with a corresponding `data-vizint-open-*` button. Triggers reference the dialog ID through `aria-controls`. Provide a submit action in setup. Use `datasetSetup` for a staged dataset picker.

Instructions are the view's own: write them where, when and how the view needs them, or leave them out when the activity explains itself.

Give returning learners a Resume action, and preserve explicit dataset links. Preview capture can use `previewHash` to show the running activity. `npm run previews` saves two screenshots: `preview.png` (768×464) for the home page and search, and `og.png` (1200×630) for link cards in social media and chat apps. Test the fresh setup separately.

### Illustrated settings

For a dataset setup dialog, put a `<fieldset data-vizint-choices>` with a
visible `<legend>` inside the form. `datasetSetup` fills it with illustrated
radios, pictured by each dataset's `drawing` or language (see
[datasets.md](datasets.md)).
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
