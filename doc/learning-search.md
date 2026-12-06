# Tag discovery

The browser search indexes view titles, descriptions, and flat
`tags` from the catalog. Matching lives in `src/shared/search-core.mjs`, shared
by the search page (`/learn/`) and the header search on every other page. The
header search suggests the top three views while typing; Enter on a suggestion
opens it, Enter otherwise opens the search page with the query.

Every tag also has a built page, `/tags/<slug>/`: its views, views that are
probably related (their other tags resemble those of the tag's views, rarer
tags counting more), and the tags that go with it. Tag links on a view's menu,
the front page's tag rows and the topic bubbles on `/me/` open it. See
`scripts/tags.mjs`. The search page still filters by `?tag=`.

What a learner did across views is shared through [learning signals](signals.md),
where manifest tags become `topic:` refs.
