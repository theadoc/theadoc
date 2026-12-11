let flushEditor;

export const flushOpenEditor = () => flushEditor?.() ?? true;

// The desktop shell asks before closing its window; a browser tab only gets a last chance to save.
export function handleWindowClose() {
  if (window.gestalter?.onClose) window.gestalter.onClose(flushOpenEditor);
  else window.addEventListener('pagehide', () => void flushOpenEditor());
}

export function registerEditorFlush(flush) {
  flushEditor = flush;
  return () => { if (flushEditor === flush) flushEditor = undefined; };
}
