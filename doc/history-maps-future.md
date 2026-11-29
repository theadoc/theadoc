# History maps: future work

These are the things left out of the MVP described in [history-maps.md](history-maps.md), roughly in order of value.

## Shapes and rendering

- **Shared borders.** Neighbouring polygons each draw their own dashed edge. Let polygons reference a shared border segment, and draw it once with dashes alternating between both colours. This matters most for Germany over Time.
- **Holes and multipart polygons.** Examples are enclaves, island empires and West Berlin. The lesson format allows only one outer ring per keyframe.
- **Morphs across shape classes.** A city point could grow into a realm, or a route could close into a region. `geometry.mjs` already resamples rings, so a point needs a ring form.
- **Label collisions.** Labels of overlapping shapes can collide. Use a greedy placement with fallbacks, and labels curved along rivers and routes.
- **Variable line width for flows**, such as emigration volumes. This was deliberately left out for one uniform stroke. If it comes back, use parallel lines or labels before varying the width.
- **Antimeridian and poles.** Anchors are interpolated in longitude and latitude, so a shape crossing 180° or reaching a pole breaks. This is needed for Polynesia, Beringia and polar exploration.
- **Coastline change.** Water or land overlays tied to a time span, for silted harbours (Ephesus, Ravenna), the Zuiderzee, Lake Texcoco and ice-age shorelines.
- **Relief.** A shaded-relief raster from Natural Earth (public domain), cut into WebP tiles as pack entries.
- **MapLibre.** Revisit only if overlays outgrow canvas plus SVG. It brings WebGL and a globe-to-Mercator switch, but adds about 250 KB and needs its own tiles.

## Explore

- **Perspectives for contested content.** Several attributed versions of a shape or number as `claim` records with `entity` attribution, plus a toggle. claim and entity are vendored but not yet accepted by the learning graph.
- **User annotations.** Points, lines and polygons with labels drawn by the learner and synced through Olymp. They stay out of practice at first.
- **More reference layers.** Modern borders (Natural Earth admin-0, coloured by attribute for topics such as suffrage), modern rivers with labels, and a scale bar.
- **Span bars on the timeline**, and a non-linear time axis for lessons that span deep time.
- **Quick checks** at the end of a chapter of stops.
- **"Report an issue" links** per entity, opening a prefilled issue with lesson, entity and year.

## Practice

- **`order`**: sort snapshots or events in time.
- **`relation`**: questions such as "Which city was not in the Hanse in 1400?"
- **`draw`**: sketch an extent or a route. Score it by `ringIoU` in `geometry.mjs`, or by self-rating after comparing with the answer. At most one per five to eight items, and never twice in a row.
- **Graded FSRS ratings** (Hard, Easy) from continuous scores instead of the 0.5 threshold.
- **Exercise-level dataset links** are set per lesson type. Give each lesson its own topic page once there are several lessons.

## Content pipeline

- **Generation from sources.** An LLM drafts lessons from retrieved source text instead of from memory. An eval checks that every entity cites a source that supports its dates. Drafts stay `reviewed: false` until a person checks them.
- **Revision pinning.** A script fetches current Wikipedia revision ids and archive snapshots, then reports links whose revision has since changed.
- **Gestalts.** Publish lesson artifacts beyond vizint, and accept `claim` and `entity` in the learning graph.

## Lessons

Candidates, with what each one tests:

| Lesson | Tests |
|---|---|
| Roman Empire | keyframes, client kingdoms (outline only), roads attached to cities, the Limes as a line, coastline change |
| Germany over Time | many polygons, enclaves, exclaves, holes, shared borders, sensitive maps (date and status in labels) |
| Emigration from Germany | flows on a global scale, port points, numbers as attributed ranges |
| Hanse | networks of points and routes, membership over time |
| Spread of Islam | rule and religion as separate overlapping layers, fuzzy diffusion, sea routes |
| History of Computing | dense points, a growing network (ARPANET), undersea cables across the antimeridian |
| History of Feminism | attributes of modern countries over time; tests whether a map is the right anchor at all |
| Polynesian navigation, Beringia | antimeridian, tiny islands, deep uncertainty, sea-level change |
| Black Death | diffusion as dated frontiers |
| Polar exploration, Magellan's circumnavigation | poles and a route around the whole globe |
| Scramble for Africa | claims against control, many new polygons within a few decades |
