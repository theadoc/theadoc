# History maps

`src/views/history-map/` lets learners step through a period of history on a globe and then practise it. The view is an engine. Each **story** (the word the view uses; datasets and files keep the older name *lesson*) is a dataset of kind `history-lesson`, such as `src/datasets/mongol-empire/`. A story is authored in `lesson.yml`, validated by `src/views/history-map/lesson.mjs`, and published as `lesson.json` by the dataset's `derive.mjs`. Further work is listed in [history-maps-future.md](history-maps-future.md).

## Shapes and style

Everything a lesson draws is one of three shapes:

- **point**: a place or event. `at: [lon, lat]` and `radius` in km. The radius is the uncertainty, and it never renders smaller than a few pixels.
- **line**: a river, route or movement. `path` is a list of `[lon, lat]` anchors or point ids, so a route stays attached to the places it joins. `directed: true` animates the dashes and adds an arrowhead.
- **polygon**: a realm or region. `keyframes` maps years to anchor lists, or to named parts with holes (see below).

A smooth Bézier curve runs through the anchors, so a handful of points makes a plausible shape. Shapes are meant to be vague: about 10 to 25 anchors for an empire is plenty.

All shapes share one dashed stroke of fixed width. Colour is free. Fill opacity is the only other lever. The base map is drawn solid, so solid means geography and dashed means the history being taught. Modern capitals are an opt-in reference layer in solid grey.

### Parts and holes

A keyframe can be a single ring of anchors, or named parts. Each part is a ring, or `outer` with named `holes`:

```yaml
keyframes:
  1900: [[68, 24], [72, 35], …]            # one ring: a part named main
  1947:
    west: [[61, 25], [74, 37], …]          # a part without holes
    east:
      outer: [[88, 21], [92, 26], …]
      holes:
        enclave: [[89, 23], [90, 23.5], …] # must lie inside its part
```

Use parts for empires split by sea or by another state (West and East Pakistan, island realms). Use holes for enclaves and princely states inside a realm. Parts and holes are matched across keyframes by name. One that is missing from a keyframe shrinks to its centre on the way there and grows from its centre on the way back. A bare ring is the part `main`, so it morphs into a later `main`. A split child starts each of its parts as the parent part nearest to it, and its holes open from a point. Practice cannot ask to sketch a polygon that has several parts in any keyframe, because a sketch is one stroke. Holes are fine: they count as outside when scoring.

## Time

- Every entity has a `span: [start, end]` in years (negative for BC). It is shown only within that span.
- Between keyframes, polygons morph. Rings are resampled to the same point count and aligned so they do not twist.
- `splitFrom: parent` starts a polygon as its parent's shape and morphs it into its own over five years. The parent ends where its children start. This is how the Mongol Empire becomes four khanates.

## Story file

```yaml
title: The Mongol Empire
topic: Mongol Empire          # topic record, within History
domain: [1180, 1370]          # the timeline's range
reviewed: false               # unreviewed stories show "draft"
layers: { empire: Empire and khanates, campaigns: Campaigns }
sources:
  golden-horde: { name: "Wikipedia: Golden Horde", revision: [Golden_Horde, 1384470359] }
icons:                        # stroke-only paths on a 24×24 grid
  quarters:
    paths: ["M4 4h7v7H4z", "M13 4h7v7h-7z", "M4 13h7v7H4z", "M13 13h7v7h-7z"]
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
stops:
  - id: four-khanates                                  # stable: progress is keyed by it
    time: 1265
    icon: quarters                                     # optional, from icons
    precision: decade                                  # year (default), decade or century
    title: Four khanates                               # tooltips and navigation only
    core: The empire breaks into four khanates         # the fact to tie to the map; ≤ 60 characters, no final period
    camera: { fit: [golden-horde, chagatai-khanate] } # or { center: [lon, lat], zoom: 4 }
    focus: [golden-horde, chagatai-khanate]           # the first one carries the callout and colours the icon
    text: …                                            # context, at most two short sentences
    more: …                                            # optional, for the curious
    sources: [division]
    ask:                                               # exercise material, see Practice
      what:
        distractors:
          - The empire unites under a single great khan
          - The Mongols split into an eastern and a western empire
          - The khanates are conquered by the Ming
      place: { target: golden-horde }
```

`npm run build` and `node --test scripts/history-map.test.mjs` reject a story that breaks the rules below.

## Icons

Each event can carry a small illustration: a hook for memory and orientation, shown on its callout, its timeline pin, and in practice. Icons are drawn by hand for each story as plain SVG path data on a 24×24 grid. The view always strokes them at the same width, with round caps and joins and no fill, in the colour of the stop's first `focus` entity. That way they read as one family. The check rejects anything but path data and absolute coordinates outside the grid. Keep icons simple: two to six strokes.

## Explore

Stops form a guided tour. Moving between stops animates the camera and the year together. Each stop emphasizes its `focus` entities and labels only those. The timeline has a pin for each event, above or below the track, with its icon. Pins stay near their year and keep apart, and a slanted stem joins a pin to its year. Clicking a pin goes to that event. A click between pins goes to the nearest pin in that lane. Where too many events crowd together, neighbours merge into a numbered pin that opens a row of them. Dragging the slider moves freely through time and offers a way back to the current event.

Each stop reads in three tiers:

1. **Core, on the map.** The year, the icon and the `core` line sit in a callout with a leader line to the first `focus` entity. The callout keeps clear of the toolbar, the panel and other labels. The panel repeats the same year and line as its heading, so the map and the panel name the same fact. A new callout appears only once the camera has arrived. The old one fades out where it stands and never moves while it fades.
2. **Context, in the panel.** `text`, short and muted.
3. **Go deeper, closed by default.** `more` and the sources. Housekeeping stays out of the panel: the draft notice and dataset credits live under “Layers & sources”. Choose a story in setup and switch via **Change story**.

Write the `core` line as the one thing a learner should link to that shape and year. Dates and numbers that only add colour go in `more`.

Visiting a stop records that it was seen. After four events have been seen, a **Practice what you learned** button appears at the bottom left of the map. Its first appearance in a story is animated, once only.

## Practice

A round has exactly five exercises, in this order:

1. **Order.** Three events go into three slots, earliest first. Cards are dragged, with mouse or touch, or tapped (a tap moves a card to the first free slot or back). Dropping a card on a filled slot pushes that card towards the nearest free slot, away from the side the new card comes in on. From the keyboard, Space picks a card up, the arrow keys move it and Space drops it. After **Check order**, cards in the right place turn green and the others red. The cards then slide into the right order, and only now show their years.
2. **What happened here?** (twice). The map shows the event's moment without labels and asks "What happened here in 1265?". The right answer is the `core` line. Three distractors are drawn from the stop's own `ask.what.distractors`, written by hand so that they are plausible for that moment. They are never picked from other events.
3. **Staged year.** The learner finds the year block by block. The first row splits the story's domain into the largest unit it spans at least one and a half times (millennia, centuries or decades). Each further row narrows it down, as far as the stop's `precision` goes. A wrong block greys out. The score loses credit for each wrong block.
4. **Place or sketch.** The mode is picked at random among those the story offers, from the shape of `ask.place.target`: a point is tapped, a polygon is sketched as an outline, and a line is drawn as a route. Sketches are one stroke and can be redrawn before checking.

The button then reads **Exit practice**. After the fifth exercise the learner chooses **Practice more** or **Back to explore**.

Choosing exercises (`practice.mjs`): each slot prefers events seen since the last practice started, then events seen earlier, then unseen ones as a fallback. Within each group it prefers exercises never done, then due ones, as scheduled by FSRS per fact. A round uses different events where it can do so without falling back to less recently seen ones. A slot without material borrows from a later kind, so a round always has five exercises.

Facts: what happened and where is `history-map/<story>/<stop>` (the what and place exercises); when it happened is `…/<stop>/when` (order and year). A score of at least 0.5 counts as recalled, and the attempt keeps its raw score. Exercises control what is visible, so labels never give away the answer.

### Sketch scoring

Region Sketch and History Map share region scoring in `theadoc/globe`. Route tolerances live in `SKETCH` in `geometry.mjs`.

- **Regions** compare the sketch and the target at the stop's time. Overlap (intersection over union) contributes 70%, size (the smaller area divided by the larger) contributes 15%, and shape (overlap after centering and rescaling both outlines) contributes 15%. Below 30% overlap, the total is reduced in proportion to overlap. The result shows all three component percentages.
- **Routes** score by the discrete Fréchet distance to the route, which respects the order of points along both lines. Half credit comes at 15% of the route's length, and at least 120 km. Undirected routes may be drawn either way.
- **Points** score by distance. Half credit comes at max(150 km, 3 × radius).

## Content tiers

Every entity has a `tier`:

- **consensus**: practise freely.
- **uncertain**: the shape or date is approximate. Use a larger radius or tolerance, or do not practise it.
- **contested**: never practised as a scored fact. The check rejects contested `ask.place` targets. Present such content as attributed positions in the stop text ("McEvedy and Jones estimate …; later work disputes …").


## Names and sources

- **Names:** use the name of the period, with the modern name in parentheses where it helps, such as "Khanbaliq (Beijing)". Choose one rule per lesson.
- **Sources:** every entity and every stop cites at least one source. A Wikipedia source is written as `revision: [Title, oldid]` and becomes an artifact with a `primaryUrl` to that exact revision. Its `urls` are the live page and an archive copy. Other sources give `primaryUrl` and optional labelled `urls`. Source names identify artifacts across theadoc apps, so keep them stable.
- **Revision ids:** look them up with the MediaWiki API (`action=query&prop=revisions&rvprop=ids`).
- **Scholarly works** are declared as a `work` and cited directly, without going through Wikipedia. A work gives `author`, `year`, `title`, an optional venue `in`, and exactly one of `doi` or `openlibrary` (an edition id such as `OL123M`, or a work id ending in `W`). Its name and link are derived from these: "Pow (2017), Title, Journal". Debates attribute positions as "Pow 2017", from the last word of `author`. Set `short` where that is wrong, such as `short: Büntgen and Di Cosmo`. Check the details on Crossref or Open Library. Name the author in the text: "Dyson (2018) judges …". A story that cites a work must keep a claim ledger that quotes or closely paraphrases the passage behind each claim under the work's key, written as `*key*`. The test checks this. Older stories still declare works as `name` plus a DOI `primaryUrl`. Those cite a work only where the pinned Wikipedia revision does.

  ```yaml
  pow-2017:
    work: { author: Stephen Pow, year: 2017, title: "…", in: "…", doi: 10.xxxx/… }
  ```
- **Claim ledger:** a story may keep a `sources.md` next to `lesson.yml` that quotes, for every claim, the passage of its source that supports it. The derive step packs only `lesson.json`. See `india-colonial`.

## Debates

A stop can set attributed positions side by side, where the disagreement is the point rather than a footnote. The positions appear under **Go deeper**, each followed by short links to its sources ("Pow 2019", "Wikipedia"). A debate needs a question and at least two positions, and every position cites at least one declared source. Debates are never practised. Keep the `core` line to what the positions agree on.

```yaml
debate:
  question: Why did the Mongols leave Hungary in 1242?
  positions:
    - view: News of Ögedei's death called the princes home for the succession.
      sources: [europe]
    - view: A cold, wet spring flooded the plain and cut grazing for the horses.
      sources: [buntgen-2016]
```

## Authoring checklist

- Every entity has a tier, a source and a sensible span. Stops run forward in time and have stable ids.
- Every stop has an icon and `ask.what` distractors: plausible for the moment, clearly wrong, and written like core lines.
- `ask.place` targets are not contested and exist at the stop's time. Across the story, offer points, regions and routes.
- Set `precision` where a date is only known to the decade or century.
- Numbers such as casualties or migrants are ranges with attribution, never single figures to memorize.
- Set `reviewed: true` only after a person has checked shapes, dates and texts against the sources.

## Base map

`world-physical` holds Natural Earth land, lakes and rivers at 1:110m and 1:50m, and at 1:10m split into 30° cells. The view loads 1:110m at once, 1:50m when zooming in, and only the 1:10m cells it needs when zoomed in close. While the globe moves, it draws a coarser level. To rebuild the files, download the layers named in `scripts/natural-earth-physical.mjs` and run it.
