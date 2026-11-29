# History maps

`src/views/history-map/` lets learners step through a period of history on a globe and then practise it. The view is an engine. Each lesson is a dataset of kind `history-lesson`, such as `src/datasets/mongol-empire/`. A lesson is authored in `lesson.yml`, validated by `src/views/history-map/lesson.mjs`, and published as `lesson.json` by the dataset's `derive.mjs`. Further work is listed in [history-maps-future.md](history-maps-future.md).

## Shapes and style

Everything a lesson draws is one of three shapes:

- **point**: a place or event. `at: [lon, lat]` and `radius` in km. The radius is the uncertainty, and it never renders smaller than a few pixels.
- **line**: a river, route or movement. `path` is a list of `[lon, lat]` anchors or point ids, so a route stays attached to the places it joins. `directed: true` animates the dashes and adds an arrowhead.
- **polygon**: a realm or region. `keyframes` maps years to anchor lists.

A smooth Bézier curve runs through the anchors, so a handful of points makes a plausible shape. Shapes are meant to be vague: about 10 to 25 anchors for an empire is plenty.

All shapes share one dashed stroke of fixed width. Colour is free. Fill opacity is the only other lever. The base map is drawn solid, so solid means geography and dashed means the history being taught. Modern capitals are an opt-in reference layer in solid grey.

## Time

- Every entity has a `span: [start, end]` in years (negative for BC). It is shown only within that span.
- Between keyframes, polygons morph. Rings are resampled to the same point count and aligned so they do not twist.
- `splitFrom: parent` starts a polygon as its parent's shape and morphs it into its own over five years. The parent ends where its children start. This is how the Mongol Empire becomes four khanates.

## Lesson file

```yaml
title: The Mongol Empire
topic: Mongol Empire          # topic record, within History
domain: [1180, 1370]          # the timeline's range
reviewed: false               # unreviewed lessons show "draft"
layers: { empire: Empire and khanates, campaigns: Campaigns }
sources:
  golden-horde: { name: "Wikipedia: Golden Horde", revision: [Golden_Horde, 1384470359] }
entities:
  golden-horde:
    shape: polygon
    label: Golden Horde
    color: "#c9a227"
    layer: empire
    span: [1260, 1370]
    splitFrom: mongol-empire
    tier: uncertain
    sources: [golden-horde]
    keyframes: { 1260: [[25, 47], [30, 52], …] }
    practice:
      identify: { distractors: [chagatai-khanate, ilkhanate, yuan-dynasty] }
      locate: {}
stops:
  - time: 1265
    title: Four khanates                                 # tooltips and navigation only
    core: The empire breaks into four khanates           # the fact to tie to the map; ≤ 60 characters, no final period
    camera: { fit: [golden-horde, chagatai-khanate] }   # or { center: [lon, lat], zoom: 4 }
    focus: [golden-horde, chagatai-khanate]             # the first one carries the callout
    text: …                                              # context, at most two short sentences
    more: …                                              # optional, for the curious
    sources: [division]
```

`npm run build` and `node --test scripts/history-map.test.mjs` reject a lesson that breaks the rules below.

## Explore

Stops form a guided tour. Moving between stops animates the camera and the year together. Each stop emphasizes its `focus` entities and labels only those. The timeline has a tick for each stop. Dragging it moves freely through time and offers a way back to the current stop.

Each stop reads in three tiers:

1. **Core, on the map.** The year and the `core` line sit in a callout with a leader line to the first `focus` entity. The callout keeps clear of the toolbar, the panel and other labels. The panel repeats the same year and line as its heading, so the map and the panel name the same fact.
2. **Context, in the panel.** `text`, short and muted.
3. **Go deeper, closed by default.** `more` and the sources. Housekeeping stays out of the panel: the draft notice, the lesson picker and the dataset credits live under "Layers & sources".

Write the `core` line as the one thing a learner should link to that shape and year. Dates and numbers that only add colour go in `more`.

After a practice answer, the map shows the callout of the stop that focuses the answered entity, nearest in time, so practice repeats the pairing that Explore showed.

Visiting a stop records one engagement per stop, targeting the facts of its focus entities. "Only what I explored" in Practice uses these engagements.

## Practice

Exercises are authored per entity under `practice`. Only practise what is worth knowing. Identifying a khanate is worthwhile. Naming a highlighted river is usually tedious, so give context entities no `practice`.

| Type | Shapes | Learner does | Scored by |
|---|---|---|---|
| `identify` | all | picks a name for the highlighted shape (authored distractors) | right or wrong |
| `locate` | polygon, point | taps the named shape among others of its kind | right or wrong |
| `place` | point | taps the map | distance, half credit at max(150 km, 3 × radius) |
| `when` | all | sets the year on the timeline (the year readout is hidden) | years off, half credit at `tolerance` |

- Each exercise controls what is visible, so labels never give away the answer.
- Sessions have ten items. Skip is always there, and a wrong answer shows the solution instead of asking again.
- Scheduling is FSRS per fact, as in the world map. A score of at least 0.5 counts as recalled, and the attempt keeps its raw score.
- A fact's first exercise is recognition (`identify` or `locate`) before production (`place`).

Each practised entity yields one fact for where it is (`history-map/<lesson>/<entity>`). Each `when` year yields one for when (`…/<entity>/at-<year>`). Facts point to the artifacts of the entity's sources through `basedOn`.

## Content tiers

Every entity has a `tier`:

- **consensus**: practise freely.
- **uncertain**: the shape or date is approximate. Use a larger radius or tolerance, or do not practise it.
- **contested**: never practised as a scored fact. The lesson check rejects `practice` on contested entities. Present such content as attributed positions in the stop text ("McEvedy and Jones estimate …; later work disputes …").

This follows the two axes in thia-gestalts `doc/core.md` ("Learning targets and content"). Facts must be true as worded. Contested assertions are claims with a name attached.

## Names and sources

- **Names:** use the name of the period, with the modern name in parentheses where it helps, such as "Khanbaliq (Beijing)". Choose one rule per lesson.
- **Sources:** every entity and every stop cites at least one source. A Wikipedia source is written as `revision: [Title, oldid]` and becomes an artifact with a `primaryUrl` to that exact revision. Its `urls` are the live page and an archive copy. Other sources give `primaryUrl` and optional labelled `urls`. Source names identify artifacts across Thia apps, so keep them stable.
- **Revision ids:** look them up with the MediaWiki API (`action=query&prop=revisions&rvprop=ids`).

## Authoring checklist

- Every entity has a tier, a source and a sensible span. Stops run forward in time.
- Practise only entities whose identity is the point. Identify distractors are of the same shape and are practised too.
- `when` years lie inside the span, and tolerances reflect real uncertainty.
- Numbers such as casualties or migrants are ranges with attribution, never single figures to memorize.
- Set `reviewed: true` only after a person has checked shapes, dates and texts against the sources.

## Base map

`world-physical` holds Natural Earth land, lakes and rivers at 1:110m and 1:50m, and at 1:10m split into 30° cells. The view loads 1:110m at once, 1:50m when zooming in, and only the 1:10m cells it needs when zoomed in close. While the globe moves, it draws a coarser level. To rebuild the files, download the layers named in `scripts/natural-earth-physical.mjs` and run it.
