#!/usr/bin/env bash
# Run as root on the VPS. deploy/deploy.sh uploads a release and calls this to switch to it.
set -euo pipefail

usage="Usage: bash install.sh RELEASE HOST"
release=${1:?$usage}
host=${2:?$usage}
[[ $release =~ ^[0-9]{8}T[0-9]{6}Z$ ]]
[[ $host =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*\.[a-zA-Z]{2,}$ ]]
[[ -d /etc/caddy/sites ]] || { echo "Prepare the host with theadoc-infra first." >&2; exit 1; }
[[ -f /srv/theadoc/releases/$release/index.html ]]

# Switch atomically: requests see either the old or the new release.
ln -sfn "releases/$release" /srv/theadoc/current.new
mv -T /srv/theadoc/current.new /srv/theadoc/current

# Sign-in and sync go to Olymp on this host through the site's own origin.
# Views run with an opaque origin and read dataset packs in byte ranges, so
# packs allow any origin. Their names carry a content hash, so they never change.
cat >/etc/caddy/sites/theadoc.caddy <<CADDY
www.$host {
    redir https://$host{uri} permanent
}

$host {
    encode zstd gzip

    handle /v1/* {
        reverse_proxy 127.0.0.1:8787
    }

    handle {
        root * /srv/theadoc/current
        @datasets path /datasets/*
        header @datasets {
            Access-Control-Allow-Origin *
            Access-Control-Allow-Headers Range
            Access-Control-Expose-Headers "Content-Range, Content-Length"
            Cache-Control "public, max-age=31536000, immutable"
        }
        @preflight {
            method OPTIONS
            path /datasets/*
        }
        respond @preflight 204
        file_server
    }
}
CADDY
caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile
systemctl reload caddy

# Keep the live release and the two before it for a quick rollback.
cd /srv/theadoc/releases
ls -1 | sort -r | tail -n +4 | { grep -vx "$release" || true; } | xargs -r rm -rf
