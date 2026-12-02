#!/usr/bin/env bash
# Build the static site and publish it as a new release on a VPS prepared by theadoc-infra.
# Run from anywhere with Node.js (see mise.toml), rsync and SSH.
set -euo pipefail

usage="Usage: bash deploy/deploy.sh SSH_TARGET HOST"
target=${1:?$usage}
host=${2:?$usage}
cd "$(dirname "$0")/.."

npm ci
VIZINT_PUBLIC_ORIGIN=https://$host npm run build

# Each release is a full copy; unchanged files are hard links to the live
# release, so only changed files travel.
release=$(date -u +%Y%m%dT%H%M%SZ)
ssh "$target" install -d -m 0755 /srv/theadoc/releases
rsync -a --no-owner --no-group --chmod=D755,F644 --info=stats1 \
    --link-dest=/srv/theadoc/current/ \
    dist/ "$target:/srv/theadoc/releases/$release/"

remote=$(ssh "$target" mktemp -d)
scp -q deploy/install.sh "$target:$remote/"
ssh "$target" "bash $remote/install.sh $release $host && rm -rf $remote"
