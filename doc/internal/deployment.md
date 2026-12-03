# Deployment

theadoc is served at `https://theadoc.de` from the VPS that theadoc-infra prepares, next to Olymp and schule.theadoc. To publish the current checkout, run:

```sh
bash deploy/deploy.sh root@theadoc.de theadoc.de
```

The script runs `npm ci` and builds with `VIZINT_PUBLIC_ORIGIN=https://theadoc.de`, so copied views can still fetch their dataset packs. It uploads `dist/` with rsync into `/srv/theadoc/releases/<time>/`. Files unchanged since the live release become hard links, so only changed files travel. `deploy/install.sh` then points `/srv/theadoc/current` at the new release, writes the Caddy site `/etc/caddy/sites/theadoc.caddy` and keeps the last three releases.

The Caddy site:

- redirects `www.theadoc.de` to `theadoc.de`,
- forwards `/v1/*`, including the WebSocket relay, to Olymp on `127.0.0.1:8787` (see [olymp.md](olymp.md)),
- serves `/datasets/` with the headers [datasets.md](../datasets.md) asks for: any origin, `Range` requests, answered preflights, and permanent caching because pack names carry their hash,
- compresses HTML, scripts and styles with zstd or gzip. Packs are not compressed, so byte ranges stay valid.

To roll back, point the link at an earlier release on the VPS:

```sh
ln -sfn releases/<time> /srv/theadoc/current.new && mv -T /srv/theadoc/current.new /srv/theadoc/current
```
