# Learning signals

Views report what the learner did with which things, and other views read those reports as hints. A world map that sees Poland practised can bold Warsaw on a history map, and a typing drill can start with the Vietnamese words a reading view saw the learner miss. Neither view knows the other exists: they share only a naming convention for the things, called a ref.

Signals are hints. A view keeps its own review evidence and scoring in its progress, and decides nothing that matters on signals alone. Without a host, as in a downloaded `view.html`, `observe` does nothing and `query` returns an empty list, and the view works the same.

The namespaces in use, who emits and reads them, and which datasets hold their values are listed in [signals-graph.md](signals-graph.md), generated from the code.

## Refs

A ref names a thing as `namespace:value`:

| Ref | Thing |
|---|---|
| `topic:bezier curves` | a topic, from a view's manifest `tags` |
| `vie-word:xin chào` | a Vietnamese flemma, as in the `tatoeba-vie` dataset |
| `wikidata:Q36` | a Wikidata item, here Poland |

- A namespace matches `^[a-z][a-z0-9-]{0,31}$`. Nothing registers namespaces. One exists because a view uses it, and two views interact because they use the same one. Reuse a namespace from [signals-graph.md](signals-graph.md) before adding one.
- Values are normalized to NFC with Unicode White_Space runs collapsed and trimmed, then case-folded with Unicode full case folding. `topic:` values therefore follow the theadoc-core name identity: `topic:Straße` and `topic:STRASSE` are one ref, and `nameId()` in `src/shared/signals.mjs` gives the core topic ID. `wikidata:` values must be item IDs and are upper-cased instead.
- A value is at most 160 characters. A ref may carry a display `label`, such as `Poland` for `wikidata:Q36`.
- Prefer identifiers someone else maintains, such as Wikidata IDs, to names: names differ between datasets ("Czechia", "Czech Republic").

## Reporting and reading

```js
import { observe, query, topics } from 'theadoc';

observe({ effort: 0.3 });                                    // played with the view's topics
observe({ about: [{ ref: 'wikidata:Q36', label: 'Poland' }, ...topics], score: 1 });
const struggled = await query({ ns: 'vie-word', limit: 200 });
```

- `observe({ about = topics, effort = 1, score })` reports one thing the learner did. `about` lists up to 32 refs, as strings or `{ ref, label }`, and defaults to the view's topics. `effort`, above 0 and at most 1, says how much it counts: about 0.3 for playing with a visualization, 1 for an answered question. Give `score` from 0 to 1 only when the work was assessed. Unscored repeats about the same refs within 30 seconds are dropped, so a view can call `observe` on every drag.
- `query({ ns, refs, own = false, limit = 50 })` returns summaries of signals from other views (and this one with `own`), filtered by namespace or by refs. Each summary is `{ ref, ns, label, effort, scored, meanScore, count, last, sources }`. `effort` and `scored` decay by half every 7 days. `meanScore` is the effort-weighted mean score, or `null` when nothing was scored. Summaries come most effort first.
- `topics` is the view's manifest tags as `{ ref: 'topic:…', label }`. `normalizeRef` gives a ref's normal form, for matching query results against a view's own data.

## Storage

The site host validates each observation, stamps the reporting view as its source, so a view cannot report as another, and adds it to one bucket per source view, ref and UTC day: `{ v: 1, source, ref, label, day, effort, scored, scoreSum, count, last }`. Buckets are stored under `theadoc/signal/v1/` + `JSON.stringify([source, ref, day])`: in Olymp for a signed-in learner, so they sync, otherwise in the `theadoc-signals` IndexedDB of the browser. Buckets older than 90 days are deleted on the next write. When two devices change the same bucket while apart, the version with more observations wins and the other is lost, which is acceptable for hints.

Which views a learner opened is not a signal. The host keeps it separately for the front page's recent row, one `{ view, at }` record per view under `theadoc/opened/v1/` + `JSON.stringify(view)` in Olymp, or in the `theadoc-opened` IndexedDB for a guest, at most 100 views. "Forget recent activity" on `/me/` clears both.

`query` asks the host for the matching buckets and sums them in the view with `summarize` from `src/shared/signals.mjs`. The learner page `/me/` reads the same buckets: topics as bubbles by recent effort, and per namespace the things the learner keeps getting wrong.

## Declarations

Local view generation asks models for these declarations through `scripts/view-generation-contract.md`. Keep it in step with this section.

A view declares the namespaces it emits and reads in `view.yml`. The notes say what the signal means, for people and agents choosing what to read:

```yaml
signals:
  emits:
    - ns: wikidata
      title: Places                       # optional; a short heading for the learner page
      values: Wikidata item ID of a place # optional; what a value is
      when: a country is found; score 1 if found at first try, else 0
    - ns: topic
      when: a country is found, scored the same way
  reads:
    - ns: wikidata
      use: bold modern capitals whose city or country was practised elsewhere
```

A dataset whose items carry ref values declares where, so the graph can count which datasets share values:

```yaml
refs:
  - ns: wikidata
    file: points.json
    path: "[].wikidata"     # [] each element, * each object value, [0] an index, .key a property
```

`npm run signals:graph` bakes [signals-graph.md](signals-graph.md), and the build bakes `signals.json` for the learner page. The CMS shows the same graph on its Signals page. `npm run check:views` fails when:

- view code uses a namespace in an `observe`, `query` or `normalizeRef` call or a `ref:` property that `view.yml` does not declare, or declares one the code never uses (unless the code builds namespaces at run time, as Sentence reading does per language)
- a view reports its topics without declaring `topic`
- a namespace is read but no view emits it
- two namespaces look like one name spelled two ways, such as `vie-word` and `vie_word` or `topic` and `topics`
- `signals-graph.md` is out of date
