// The `theadoc` module every view can import. It is bundled into the view, so
// a view stays one self-contained HTML file.
export {
  context, embedded, progress, historyReady, state, recentTags, rememberTags,
} from './view.js';
/** @typedef {import('./view.js').ProgressEntry} ProgressEntry */
export { DatasetSlot, datasetPicker, slot } from './datasets.js';
export { datasetSession, loadProblem, scopedState } from './session.js';

/**
 * @typedef {import('./session.js').ScopedState} ScopedState
 * @typedef {import('./session.js').SessionStatus} SessionStatus
 */
export { DatasetError, Pack } from './pack.js';
export { activityPanel, datasetSetup } from './activity-controls.js';
export { illustratedChoice } from './illustrated-choice.js';
export { datasetChoice } from './choice-drawings.js';
