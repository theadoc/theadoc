# Tag discovery and recent activity

The browser search indexes view and exercise titles, descriptions, and flat
`tags` from the catalog. Tags used by several views also appear as browse
links on the front page.

Views can call `rememberTags(tags, { signal, weight })` with plain-text labels.
The signal is `practiced`, `struggled`, or `interested`, and the weight is a
number greater than zero and at most one. Declared tags for a selected
exercise contribute at half weight. Use item labels the destination could
match against its own content.

`await recentTags({ signal, limit })` returns labels and scores from other
views. Scores halve every seven days and samples expire after 30 days. The
pool follows the current guest or signed-in Olymp profile. A standalone
view gets an empty list. Use the results for presentation and ranking.
Keep review evidence in the owning view.
