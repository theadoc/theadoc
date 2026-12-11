// Registers the service worker (scripts/pwa.mjs) so the app installs and its
// pages open offline. Pages sit at different depths; the worker lives at the
// site root, next to this module.
if ('serviceWorker' in navigator && globalThis.isSecureContext) {
  navigator.serviceWorker.register(new URL('./sw.js', import.meta.url)).catch(() => {});
}
