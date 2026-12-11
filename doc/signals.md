# Learning signals

Views record what the learner did with which things as learning events, and other views read those events as hints. A world map that sees Poland practised can bold Warsaw on a history map, and a typing drill can start with the Vietnamese words a reading view saw the learner miss. Neither view knows the other exists: they share only a naming convention for the things, called a ref.

Every learning event is a theadoc-core `learningEvent` record (see `vendor/thia-gestalts/doc/core.md`): the one record of learning history, shared with the desktop and mobile apps and the J2 trainer. A view's own events are its history: it replays them for its own scheduling, keeping details only it reads in the event's `data`. Other views' events are hints: decide nothing that matters on them alone. Without a host, as in a downloaded `view.html`, events stay in the view's local state, `query` returns an empty list, and the view works the same.

The namespaces in use, who emits and reads them, and which datasets hold their values are listed in [signals-graph.md](signals-graph.md), generated from the code.

## Refs

A ref names a thing as `namespace:value`:

| Ref | Thing |
|---|---|
| `topic:rounding` | a topic, from a view's manifest `tags` |
| `vie-word:xin chào` | a Vietnamese flemma, as in the `tatoeba-vie` dataset |
| `wikidata:Q36` | a Wikidata item, here Poland |

- A namespace matches `^[a-z][a-z0-9-]{0,31}$`. Nothing registers namespaces. One exists because a view uses it, and two views interact because they use the same one. Reuse a namespace from [signals-graph.md](signals-graph.md) before adding one.
- Values are normalized to NFC with Unicode White_Space runs collapsed and trimmed, then case-folded with Unicode full case folding. `topic:` values therefore follow the theadoc-core name identity: `topic:Straße` and `topic:STRASSE` are one ref, and `nameId()` in `src/shared/signals.mjs` gives the core topic ID. `wikidata:` values must be item IDs and are upper-cased instead.
- A value is at most 160 characters. A ref may carry a display `label`, such as `Poland` for `wikidata:Q36`.
- Prefer identifiers someone else maintains, such as Wikidata IDs, to names: names differ between datasets ("Czechia", "Czech Republic").

## Recording and reading

```js
import { history, learn, query, topics } from 'theadoc';

learn();                                                     // played with the view's topics
learn({ about: [{ ref: 'wikidata:Q36', label: 'Poland' }, ...topics], score: 1, data: { country: 'POL' } });
const mine = history();                                      // this view's events, oldest first
const struggled = await query({ ns: 'vie-word', limit: 200 });
```

- `learn({ about = topics, score, data })` records one thing the learner did and returns the event. `about` lists up to 32 refs, as strings or `{ ref, label }`, and defaults to the view's topics. Give `score` only when the work was assessed: -1 or 1 for wrong or right, or -2, -1, 1, 2 (again, hard, good, easy) when the view tells more. The view picks the score where it records the event; `theadoc/srs` replays scores as FSRS ratings. `data` holds a small JSON object only this view reads back. Repeats about the same refs within 30 seconds with neither score nor data are dropped, so a view can call `learn` on every drag.
- `history()` returns this view's own events as `{ id, at, about, score, data, … }`, sorted by time and ID. Use `await historyReady()` before replaying a hosted view.
- `query({ ns, refs, own = false, limit = 50 })` returns summaries of events from other views and apps (and this one with `own`), filtered by namespace or by refs. Each summary is `{ ref, ns, label, effort, scored, meanScore, count, last, sources }`. `effort` counts events and `scored` the scored ones, both decaying by half every 7 days. `meanScore` is the decayed share of scored events that succeeded (score above 0), or `null` when nothing was scored. Summaries come most effort first.
- `topics` is the view's manifest tags as `{ ref: 'topic:…', label }`. `normalizeRef` gives a ref's normal form, for matching query results against a view's own data.

## Storage

The site host validates each event, stamps the recording view as its `source` (`theadoc/<view>`), so a view cannot record as another, and stores it as a `learningEvent` record: in Olymp for a signed-in learner, so it syncs, otherwise in the `theadoc-learning-events` IndexedDB of the browser. Events are never changed or deleted.

Which views a learner opened is not a learning event. The host keeps it separately for the front page's recent row, one `{ view, at }` record per view under `theadoc/opened/v1/` + `JSON.stringify(view)` in Olymp, or in the `theadoc-opened` IndexedDB for a guest, at most 100 views. `/me/` can forget it.

`query` asks the host for the matching events and sums them in the view with `summarize` from `src/shared/signals.mjs`. The learner page `/me/` reads the same events: topics as bubbles by recent effort, and per namespace the things the learner keeps getting wrong.

## Declarations

Local view generation asks models for these declarations through `scripts/view-generation-contract.md`. Keep it in step with this section.

A view declares the namespaces it emits and reads in `view.yml`. The notes say what the signal means, for people and agents choosing what to read:

```yaml
signals:
  emits:
    - ns: wikidata
      title: Places                       # optional; a short heading for the learner page
      values: Wikidata item ID of a place # optional; what a value is
      when: a country is found; score 1 if found at first try, else -1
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

- view code uses a namespace in a `learn`, `query` or `normalizeRef` call or a `ref:` property that `view.yml` does not declare, or declares one the code never uses (unless the code builds namespaces at run time, as Sentence reading does per language)
- a view reports its topics without declaring `topic`
- a namespace is read but no view emits it
- two namespaces look like one name spelled two ways, such as `vie-word` and `vie_word` or `topic` and `topics`
- `signals-graph.md` is out of date
