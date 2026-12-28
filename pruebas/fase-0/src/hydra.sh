#!/bin/sh
# Un Hydra de usar y tirar, en memoria y con sus propios puertos
cat > tmp/hydra.yml <<Y
dsn: memory
urls: { self: { issuer: http://localhost:14444/ }, login: http://localhost/x, consent: http://localhost/x }
strategies: { access_token: opaque }
secrets: { system: [$(openssl rand -hex 16)] }
Y
docker run -d --rm --name surco-fase0-hydra --pull never -e SQA_OPT_OUT=true -p 127.0.0.1:14444:4444 -p 127.0.0.1:14445:4445 -v "$PWD/tmp/hydra.yml:/etc/hydra.yml:ro" oryd/hydra:v26.2.0 serve all --config /etc/hydra.yml --dev >/dev/null
