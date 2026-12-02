# Connect theadoc to Olymp

Build and serve theadoc with the current Olymp upstream:

```sh
npm ci
npm run build
OLYMP_ORIGIN=https://olymp.theadoc.de npm start
```

Open `http://127.0.0.1:8000` and sign in to Olymp from the site. The browser SDK makes requests to the web app's origin, so production needs a same-origin reverse proxy for `/v1/*` that preserves the full path, method, body and Olymp authentication headers. On `https://theadoc.de` the Caddy site from `deploy/install.sh` forwards `/v1/*` to Olymp on the same host.

When Olymp moves, confirm outstanding writes have synced and update `OLYMP_ORIGIN` before restarting the Node server, or retarget the production proxy. Keep the public theadoc origin stable so browsers keep their local replica and session. Sign in again if the service rejects the old session.

When moving the service to a new VPS, preserve the Olymp SQLite database and its matching `opaque-setup-v1` from `/var/lib/olymp`. They keep existing accounts and synced data available at the new HTTPS endpoint.
