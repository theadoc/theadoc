// theadoc-desktop: its preload bridge (`window.gestalter`) reaches the local
// backend, which reads folders and keeps the plain-file copy. A local model
// comes with the backend's localLLM method; until then it stays off.
// See src/hosts/README.md.
export const host = 'desktop';

const bridge = 'gestalter' in globalThis;

/** @type {{ localLLM: boolean, fs: boolean }} */
export const capabilities = { localLLM: false, fs: bridge };
