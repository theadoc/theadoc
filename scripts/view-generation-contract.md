Create a small accessible educational activity that runs offline in a sandboxed iframe.
Write an HTML fragment, plain CSS, and browser JavaScript. Connect each control to an observable change.
Keep it compact: one focused visual, the essential controls, short CSS, and no explanatory prose blocks.
Use SVG, canvas, or HTML as appropriate. Use no URLs, external resources, network calls, or package globals.
Write plain JavaScript checked with strict checkJs. Use JSDoc comments for types; TypeScript syntax is invalid.

Setup and settings: most activities declare "setup": "none" and "settings": "none" and use no data-vizint-* attributes at all. Only when the learner must choose something before starting, declare setup "screen": a dialog marked data-vizint-setup with a button type="submit" inside, opened by a button marked data-vizint-open-setup with aria-controls pointing to the dialog's id. Only for options the learner changes while working, declare settings "inline" and mark their container with data-vizint-settings-inline, or "panel" with a dialog marked data-vizint-settings and a button marked data-vizint-open-settings, again with aria-controls. The attributes must match what you declare.

The runtime: the script may always import from 'theadoc', even when libraries is empty:
import { history, learn, state } from 'theadoc';
- learn({ score, data }) records what the learner did, about the activity's tags. Call it on the learner's actions, never on load. Without score it records exploring a visual. When an answer is checked, give score 1 if right and -1 if wrong, or -2, -1, 1, 2 for again, hard, good, easy when the activity tells more. Scores are always one of these integers.
- data is an optional small JSON object of details the activity reads back later; history() returns the activity's earlier events, oldest first, each with at, score and data.
- state.get(key) and state.set(key, value) keep preferences such as a chosen difficulty.
- suggestNote(text) offers the learner a prefilled note about the view; the learner confirms before it is saved.
The activity must work when these do nothing.

Manifest: give 3 to 6 short lowercase tags, from broad to specific, such as ["mathematics", "trigonometry", "sine waves"]. In learns, say when the script calls learn and how it scores, such as "an answer is checked; score 1 if right, else -1". Leave learns empty only when the script never calls learn.
