# theadoc

## Core Idea

A static website with the goal of covering a wide, wide range of fields with interactive visualizations and learning exercises.

## Structure

- Views own progress; flat tags support discovery; namespaced learning signals (`observe`/`query`, see doc/signals.md) support cross-references
- Before a view emits or reads signals, read doc/signals-graph.md and reuse an existing namespace where one fits
- Optional sign-in and sync via the SDK from olymp.theadoc

## Access

- Other theadoc repos are checked out as sibling projects. Feel free to read them, ask for access if lacking. Do not guess at their contents.

## Misc

- Always commit cleanly to main.