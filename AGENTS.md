# theadoc

## Core Idea

A static website with the goal of covering a wide, wide range of fields with interactive visualizations and learning exercises.

## Structure

- Views record learning events (theadoc-core `learningEvent`, `learn`/`history`/`query`, see doc/signals.md) and own their scoring; flat tags support discovery; namespaced refs in events support cross-references
- Before a view emits or reads signals, read doc/signals-graph.md and reuse an existing namespace where one fits
- Optional sign-in and sync via the SDK from olymp.theadoc

## Access

- Other theadoc repos are checked out as sibling projects. Feel free to read them, ask for access if lacking. Do not guess at their contents.

## Misc

- Always commit cleanly to main. Never create feature branches or leave branches lying around.

## Shared formats

- `vendor/thia-gestalts` holds theadoc-core's record schemas. Refresh it with `scripts/vendor-gestalts.sh [commit]` and never edit it by hand. Records written to Olymp must conform to it; the tests check this.
