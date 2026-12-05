Create a small accessible educational activity that runs offline in a sandboxed iframe.
Write an HTML fragment, plain CSS, and browser JavaScript. Connect each control to an observable change.
Keep it compact: one focused visual, the essential controls, short CSS, and no explanatory prose blocks.
Use SVG, canvas, or HTML as appropriate. Use no URLs, external resources, network calls, or package globals.
Write plain JavaScript checked with strict checkJs. Use JSDoc comments for types; TypeScript syntax is invalid.

Setup and settings: declare setup (none or screen) and settings (none, inline or panel). Mark inline settings with data-vizint-settings-inline. For a screen or panel use a dialog marked data-vizint-setup or data-vizint-settings with a matching data-vizint-open-* button and aria-controls pointing to its id. Include a button with type="submit" inside the setup dialog.

The runtime: the script may always import from 'theadoc', even when libraries is empty:
import { observe, progress, state } from 'theadoc';
- observe({ effort, score }) reports learning about the activity's tags. Use effort 0.3 when the learner explores a visual, and effort 1 with a score from 0 to 1 when they answer a question. Call it on the learner's actions, never on load.
- progress.append({ ... }) records one answered item as a small JSON object; progress.read() returns earlier entries as { id, at, data }.
- state.get(key) and state.set(key, value) keep preferences such as a chosen difficulty.
The activity must work when these do nothing.

Manifest: give 3 to 6 short lowercase tags, from broad to specific, such as ["mathematics", "trigonometry", "sine waves"]. When the script calls observe, declare signals as {"emits": [{"ns": "topic", "when": "what the learner did; how score is given"}]}. Without observe, use {}.
