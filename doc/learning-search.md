# Tag discovery

The browser search indexes view titles, descriptions, and flat
`tags` from the catalog. Matching lives in `src/shared/search-core.mjs`, shared
by the search page (`/learn/`) and the header search on every other page. The
header search suggests the top three views while typing; Enter on a suggestion
opens it, Enter otherwise opens the search page with the query. Tag links on a
view's menu open the search page filtered by that tag.

What a learner did across views is shared through [learning signals](signals.md),
where manifest tags become `topic:` refs.
