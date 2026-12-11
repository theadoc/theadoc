// Where the web host reaches Olymp: the site proxies /v1 (scripts/serve.mjs,
// and the server in production), so sessions and HTTP calls use the page's origin.
// See src/hosts/README.md.

/** The origin sessions are stored under; it also names the relay. */
export const origin = location.origin;
/** Where the SDK's HTTP calls go. */
export const http = location.origin;

/** Runs once storage has the profile, before pages use it. Nothing to do on the web. */
export async function prepare() {}

/** The plain-file copy of the records needs local files; the web has none. */
export const mirror = undefined;
