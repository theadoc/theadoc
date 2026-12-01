# View folders

Add each activity under `src/views/<slug>/` with `activity.html`, `activity.css`, `activity.js`, and `view.yml`. The folder name becomes the published slug. Keep shared code outside this directory.

## Standalone views

A view is one self-contained HTML file. The build publishes it as `<slug>/view.html`, and the site embeds exactly that file. A view does all of its own learning logic: it generates questions, grades answers, schedules practice and shows feedback. It must work when opened on its own, in any iframe, or as a copied file. A host can listen to it, but a view never waits for one.

`activity.js` may import:

- the `vizint` runtime,
- the packages declared in `libraries` (`d3`, `three`, `katex`, `ts-fsrs`),
- shared libraries declared in `libraries`, such as `vizint/srs` (see [Shared libraries](#shared-libraries)),
- modules inside its own folder, such as `./scheduler.mjs` or `./projection.ts`.

The build bundles all of these into the page, so a built `view.html` stays one self-contained file. `npm run check:views` type-checks the activity and everything it imports.

## Shared libraries

Code that several views need, but that is not part of the runtime's contract with a host, lives in `src/lib/<name>/` and is imported as `vizint/<name>`. A view declares it in `libraries` like a package:

```yaml
libraries: [d3, vizint/events, vizint/srs]
```

- `scripts/activity-libraries.mjs` registers each library with a summary and the packages it `requires`. `package.json` exports it as `vizint/<name>`, so Node tests import it by the same name.
- A library may import the runtime, files in its own folder and its required packages. It may not import view code or other folders.
- Add a library only once two views need the same code. Keep the rest in the view.
- Shared libraries are offered to checked-in views, not to view generation.
- A library that rebuilds learner state from history, like `vizint/srs`, changes every learner's schedule when it changes. Pin its behaviour with tests on fixed histories, as `scripts/replay.test.mjs` does.

- `vizint/events`: `learningEvents` filters a view's learning events, keeps each id once and orders them for replay.
- `vizint/srs`: `review` and `PASS` update FSRS cards from attempt scores, `isDue` and `retrievability` read them.

## The `vizint` runtime

```js
import { attempt, engage, history, historyReady, slot, datasetPicker, datasetSession, loadProblem, state, target } from 'vizint';
```

- `engage({ targets?, activity? })` records one engagement per page load and activity. Call it on the learner's first meaningful interaction. Pass a refined `activity`, such as `history-map/mongol-empire/stop/3`, and `targets` to record each step of a guided tour once.
- `attempt({ score, targets?, activity? })` records a graded attempt with a score from 0 to 1. Without `targets` it uses the view's defaults: the assessed targets and topics of its single exercise. `activity` refines the activity ID, for example `world-map/find-on-world-map`.
- `target(kind, keyOrName)` looks up a target the view declares: facts and skills by key, topics by name. Views never build IDs themselves.
- `history()` returns this view's past events, oldest first. It starts with whatever a host supplied and always includes the view's own observations. `await historyReady()` waits briefly for a host's history before the first exercise is scheduled. It returns at once when there is no host.
- `state.get(key)` and `state.set(key, value)` keep small preferences. They are stored in `localStorage` where the view may use it, in memory otherwise, and in the host when one is present.
- `datasetSession(…)` runs a dataset view's load-and-start cycle, and `loadProblem(status, fallback)` shows a failed load. See [Datasets](#datasets).

When a view is embedded, the runtime posts `hello`, `observation`, `state` and `height` messages to its parent, and accepts `history` from it. The site host (`src/shared/host.mjs`) is the same for every view. It stores observations whose targets the view declares, replies with history and stored state, and never grades.

## Manifest

A manifest requires `title`, `intro`, and `type` (`engagement` or `attempt`). Add learning links to satisfy graph validation. Use `modelTextures: true` for views that decode embedded glTF textures from blob URLs. Use `activity` to retain a stable activity ID when it differs from the slug, and `order` to control homepage placement. Unordered views follow ordered views. Slugs break ties. `media: true` allows audio and video from blob URLs.

Define learning records under `learning.records` or an exercise's `records`. Reference topics by name, facts and skills by key, questions by UUID, and views by activity ID. Put data-derived learning in a colocated `content.mjs` default export and declare `learningModule: content.mjs` in the manifest. The module receives `(app, { datasets })`, with the datasets of each slot, so learning targets can come from the same data the view shows. An exercise in `content.mjs` may name `dataset: { slot, id }`, so that its page link opens the view on that dataset.

An exercise in `content.mjs` may also declare bulk targets: `bulk: { prefix, records }`, where `prefix` is a full key prefix ending in `/`, such as `key:<app>:word/ita/`, and `records` lists facts or skills under it. Use this for thousands of targets, such as one fact per word of a language. Bulk targets are checked like other records, but they stay out of the learning graph, its pages and search. The build writes each set to a hashed file `dist/<slug>/targets/<exercise>.<hash>.json`. The page carries only the prefixes, so `target()` accepts any NFC key under a prefix without loading the list. The host loads the file when an event first names one of its targets, verifies the hash and drops events that name targets missing from it.

A view may report events for any record it declares or links. An attempt view needs at least one exercise that assesses something.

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

Topic IDs follow the Gestalt identity algorithm through `nameId` in `src/name-id.mjs`, so a topic named in vizint matches the same name in other Thia apps. Content modules use it rather than deriving IDs themselves.

## Topic links

Say how topics relate where the relation is motivated, rather than in a global taxonomy. A view can assert links in `learning.topicLinks`:

```yaml
topicLinks:
  - subject: {kind: topic, name: mean squared error}
    relation: within
    object: {kind: topic, name: statistics}
```

`within` points from a narrower topic to a broader one. A topic can sit within several broader topics, and cycles are tolerated. `related` is symmetric. These are vizint's assertions, so other apps and learners can add or disagree with them.

A topic that deserves its own page, such as one that gathers several views, gets a folder at `src/topics/<slug>/topic.yml`. The folder declares the topic record and its outgoing links:

```yaml
name: Statistics
intro: Ways to describe data and measure how well a model fits it.
links:
  - relation: within
    target: {kind: topic, name: mathematics}
```

Topic pages list broader, narrower and related topics, and also the views reached through narrower topics.

## Checks

- `npm run check:views` validates manifests, learning links, and activity scripts.
- `npm run check:standalone` builds the site. It then checks that every `view.html` runs without a host and that a copied view works offline on its inline data. It also checks that the site host stores only declared targets.

Planned and considered changes to dataset loading, scheduling and shared libraries are in [views-future.md](views-future.md).


## Viewport sizing

Content views use ordinary document flow. The compiled document reports its body border-box height to an embedding host, including body padding. Keep content height intrinsic and allow scrolling in a bounded viewport.

Use `sizing: viewport` for maps, boards, and other layouts that take their height from the host. Size the stage to its available space, observe the drawing container when rendering depends on pixel dimensions, and preserve learner state as the viewport changes. Both modes also run standalone.
