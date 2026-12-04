# History Map: lesson places have no Wikidata IDs

History Map reacts to `wikidata:` signals only on its modern-capitals layer.
The lesson's own places (Lübeck, Hamburg, Karakorum, …) carry no IDs, so a
city practised in City Map cannot highlight or prefer the matching place in a
story.

## Evidence

- Lesson entities are keyed by kebab-case slugs, e.g. `lubeck` in
  `src/datasets/hanse/lesson.yml`, with `label`, `at`, `span` and `sources`.
- The only link to an outside identity is the pinned English Wikipedia
  revision of a source, e.g. `revision: [Lübeck, 1388988189]`.
- `normalizeLesson` in `src/views/history-map/lesson.mjs` copies only the
  fields it lists (`shape, label, color, layer, span, tier, sources`), so a new
  field would be dropped.
- `world-capitals` carries `wikidata` and `countryWikidata` and is the only
  `reference-points` dataset; see doc/signals-graph.md.

## Next steps

- Add an optional `wikidata` field to lesson entities and keep it in
  `normalizeLesson`.
- Fill it once per lesson with a script that resolves the pinned enwiki
  titles through Wikidata sitelinks (`wbgetentities?sites=enwiki&titles=…`),
  and check the results by hand: a source title is not always the entity
  itself (`Hanseatic_League`).
- Declare `refs` for the lesson datasets so the graph shows their overlap
  with `world-cities`.
- Decide how a lesson uses the signal: emphasise practised places, or order
  practice stops by them. Practice itself could also emit `wikidata:` for
  places the learner placed or named.
