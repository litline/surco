#!/bin/sh
# Builds the relay for the browsers (native/relay) in Docker, and leaves it where the web takes it from. What it makes is
# in the repository: it only has to be done again when native/relay changes
set -eu

cd "$(dirname "$0")/.."
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT

docker buildx build --file native/relay/Dockerfile --output "type=local,dest=$out" native

mkdir -p src/ssr/app/relay/wasm
cp "$out/relay.js" "$out/relay.d.ts" src/ssr/app/relay/wasm/
cp "$out/relay_bg.wasm" public/relay.wasm
