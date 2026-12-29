#!/bin/sh
# Builds the image of who brings the links of YouTube (Dockerfile.work) and pushes it to the registry of the cluster.
#   sh scripts/push-work.sh <version>
# Only for the pipelines of Forgejo, and only for the architecture of the cluster: something runs while it is built. The
# last yt-dlp is asked for each time, also when the rest of the image is already built
set -eu
node scripts/build-cli.mjs
exec "${BUILDX:-buildx}" build --platform linux/amd64 --file Dockerfile.work \
    --build-arg "VERSION=$1" --build-arg "REVISION=$(git rev-parse HEAD)" \
    --tag "registry.xuty.dev/surco-work:$1" --push .
