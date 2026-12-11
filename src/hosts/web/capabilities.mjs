// What this host can do beyond the baseline every target has. Pages offer a
// flow that needs one only when it is here; see src/hosts/README.md.
// The website and installable app: nothing beyond the baseline.
export const host = 'web';

/** @type {{ localLLM: boolean, fs: boolean }} */
export const capabilities = { localLLM: false, fs: false };
