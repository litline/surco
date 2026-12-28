#!/bin/sh
# Prueba del móvil bloqueado. Abre la página a la red de casa mientras esté en marcha: Ctrl+C la cierra
cd "$(dirname "$0")"; sh construir.sh
IP=$(ip -4 route get 1.1.1.1 | sed -n 's/.*src \([0-9.]*\).*/\1/p')
rm -f tmp/registro.jsonl
echo "En Chrome del móvil, con la misma wifi:"
echo "  1. chrome://flags/#unsafely-treat-insecure-origin-as-secure  ->  http://$IP:4400  ->  Enabled  ->  Relaunch"
echo "  2. Abre http://$IP:4400 y pulsa 'Probar 10 canciones seguidas'"
echo "  3. Bloquea la pantalla y déjalo 30 minutos"
HOST=0.0.0.0 PORT=4400 WEB=tmp/kib64 exec node tmp/servidor.mjs
