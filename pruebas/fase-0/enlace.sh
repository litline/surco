#!/bin/sh
# Prueba del móvil por un enlace HTTPS temporal de Cloudflare. Solo pasa la página: el audio va directo por la wifi
cd "$(dirname "$0")"; sh construir.sh; [ ! -f tmp/registro.jsonl ] || mv tmp/registro.jsonl "tmp/registro-$(date +%m%d-%H%M%S).jsonl"
HOST=127.0.0.1 PORT=4400 WEB=tmp/kib64 node tmp/servidor.mjs & S=$!
trap 'kill $S; docker stop -t 2 surco-fase0-enlace >/dev/null' EXIT INT TERM
docker run --rm --name surco-fase0-enlace --pull never --network host cloudflare/cloudflared:2026.12.2 tunnel --no-autoupdate --url http://127.0.0.1:4400
