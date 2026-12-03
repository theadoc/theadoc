# Connect theadoc to Olymp

Build and serve theadoc with the current Olymp upstream:

```sh
npm ci
npm run build
OLYMP_ORIGIN=https://olymp.theadoc.de npm start
```

Open `http://127.0.0.1:8000` and sign in to Olymp from the site. The browser SDK makes requests to the web app's origin, so production needs a same-origin reverse proxy for `/v1/*` that preserves the full path, method, body, Olymp authentication headers and WebSocket upgrades (the sync relay is `/v1/relay`). `scripts/serve.mjs` does this locally. On `https://theadoc.de` the Caddy site from `deploy/install.sh` forwards `/v1/*` to Olymp on the same host.

Olymp stores no records. Signed-in browsers keep the complete data in IndexedDB and sync with the account's other devices while they are online at the same time. The account dialog shows the status, the signed-in devices (with per-device sign-out) and account deletion.

When Olymp moves, update `OLYMP_ORIGIN` before restarting the Node server, or retarget the production proxy. Keep the public theadoc origin stable so browsers keep their local replica and session. When moving the service to a new VPS, preserve `/var/lib/olymp` (accounts, sessions and the matching `opaque-setup-v1`) so existing sign-ins keep working.
