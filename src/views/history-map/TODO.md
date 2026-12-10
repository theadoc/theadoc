# History maps: future work

These are the things left out of the MVP described in [history-maps.md](history-maps.md), roughly in order of value.

## Shapes and rendering

- **Shared borders.** Neighbouring polygons each draw their own dashed edge. Let polygons reference a shared border segment, and draw it once with dashes alternating between both colours. This matters most for Germany over Time.
- **Sketching multipart regions.** Practice skips sketching polygons with several parts, because a sketch is one stroke. Several strokes would allow it.
- **Morphs across shape classes.** A city point could grow into a realm, or a route could close into a region. `geometry.mjs` already resamples rings, so a point needs a ring form.
- **Label collisions.** Labels of overlapping shapes can collide. Use a greedy placement with fallbacks, and labels curved along rivers and routes.
- **Variable line width for flows**, such as emigration volumes. This was deliberately left out for one uniform stroke. If it comes back, use parallel lines or labels before varying the width.
- **Antimeridian and poles.** Anchors are interpolated in longitude and latitude, so a shape crossing 180° or reaching a pole breaks. This is needed for Polynesia, Beringia and polar exploration.
- **Coastline change.** Water or land overlays tied to a time span, for silted harbours (Ephesus, Ravenna), the Zuiderzee, Lake Texcoco and ice-age shorelines.
- **Relief.** A shaded-relief raster from Natural Earth (public domain), cut into WebP tiles as pack entries.
- **MapLibre.** Revisit only if overlays outgrow canvas plus SVG. It brings WebGL and a globe-to-Mercator switch, but adds about 250 KB and needs its own tiles.

## Explore

- **Perspectives for contested shapes and numbers.** Stops can now set attributed positions side by side in text (`debate`). Still missing: several attributed versions of a shape or number on the map, with a toggle.
- **User annotations.** Points, lines and polygons with labels drawn by the learner and synced through Olymp. They stay out of practice at first.
- **More reference layers.** Modern borders (Natural Earth admin-0, coloured by attribute for topics such as suffrage), modern rivers with labels, and a scale bar.
- **Span bars on the timeline**, and a non-linear time axis for lessons that span deep time.
- **Quick checks** at the end of a chapter of stops.
- **"Report an issue" links** per entity, opening a prefilled issue with lesson, entity and year.

## Practice

- **`relation`**: questions such as "Which city was not in the Hanse in 1400?"
- **Tune sketching after user tests**: the stroke UX (one stroke, redraw), the `SKETCH` thresholds, and whether to show coverage and offset separately, or let learners rate themselves after comparing.
- **Graded FSRS ratings** (Hard, Easy) from continuous scores instead of the 0.5 threshold.
- **Exercise-level dataset links** are set per lesson type. Give each lesson its own topic page once there are several lessons.

## Content pipeline

- **Generation from sources.** An LLM drafts lessons from retrieved source text instead of from memory. An eval checks that every entity cites a source that supports its dates. Drafts stay `reviewed: false` until a person checks them.
- **Revision pinning.** A script fetches current Wikipedia revision ids and archive snapshots, then reports links whose revision has since changed.

## Lessons

Written so far: `mongol-empire`, `mongol-empire-expert` (lesser-known turns and the debates about them, citing scholarly works directly, with a claim ledger), `hanse`, `history-of-computing` (its network stays clear of the antimeridian, so transpacific cables wait for antimeridian support) and `india-colonial` (multipart realms and princely states as holes; contested death tolls as attributed ranges) and `viet-nam` (a three-millennium span from Đông Sơn to Đổi Mới; realms that split and reunify).

Candidates, with what each one tests:

| Lesson | Tests |
|---|---|
| Roman Empire | keyframes, client kingdoms (outline only), roads attached to cities, the Limes as a line, coastline change |
| Germany over Time | many polygons, enclaves, exclaves, holes, shared borders, sensitive maps (date and status in labels) |
| Emigration from Germany | flows on a global scale, port points, numbers as attributed ranges |
| Spread of Islam | rule and religion as separate overlapping layers, fuzzy diffusion, sea routes |
| History of Feminism | attributes of modern countries over time; tests whether a map is the right anchor at all |
| Polynesian navigation, Beringia | antimeridian, tiny islands, deep uncertainty, sea-level change |
| Black Death | diffusion as dated frontiers |
| Polar exploration, Magellan's circumnavigation | poles and a route around the whole globe |
| Scramble for Africa | claims against control, many new polygons within a few decades |

## Known issues

- **Possibly flaky standalone check.** `npm run check:standalone` failed twice in a row on "history map highlights a recent country only with modern reference enabled": it timed out waiting for `#stop-core` to read "Henry the Lion rebuilds Lübeck" in the hosted page. The next run, on an identical build, passed. Driving the hosted page by hand showed the right first event and no script errors. The cause has not been found. Suspicions, none of them verified:
  - A race between the host replaying stored history or state into the frame and `start()` restoring the saved `stop`, so the view opens on another event.
  - A timing change from the reworked start-up path (`renderPins`, the callout that waits for the camera, `updateToggle` reading progress), which pushes the first `showStop` past the check's assumptions.
  - Leftover state from the world-map check that runs just before it in the same browser context.

  Next step: repeat the check several times and log the frame's console and `#stop-core` on failure.
