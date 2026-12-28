#!/bin/sh
# Junta la prueba con el código de Vitral, que solo se lee
cd "$(dirname "$0")"; V=${VITRAL:-../../../vitral}
B="/home/xuty/Documentos/dev/webs/vitral/node_modules/.bin/esbuild --bundle --log-level=warning --alias:@vitral=$V/src"
$B src/servidor.ts --platform=node --format=esm --target=node24 --packages=external --alias:@package=$V/src/package/index.ts --outfile=tmp/servidor.mjs
for K in 256 64; do D=tmp; [ $K = 64 ] && D=tmp/kib64
  $B src/pagina.ts --define:KIB=$K --format=esm --outfile=$D/pagina.js; $B src/sw.ts --define:KIB=$K --outfile=$D/sw.js; $B src/almacen.ts --outfile=$D/almacen.js
done
$B src/navegadores.ts --platform=node --format=esm --target=node24 --outfile=tmp/navegadores.mjs
