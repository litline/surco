# Desplegar Surco en el clúster

[← Surco](../README.md) · [Development](development.md) · [Diseño](diseno.md) · **Despliegue**

De pruebas: **sin copias de seguridad, así que no guardes aquí nada que no tengas en otro sitio.**

Los manifiestos están en `xuty-lab/xuty-dev`, en `apps/surco`. Van con lo que necesitan de los demás:

| Dónde | Qué |
|---|---|
| `access/clients` | Los clientes de Hydra: el de las personas, el que publica la imagen y el que la descarga |
| `access/registry` | Los permisos de esos dos en el registro |
| `infrastructure/forgejo` | El repositorio, su espejo en GitHub y el secreto de su flujo |
| `infrastructure/image-automation` | Flux sigue las versiones nuevas |
| `identity/bia` | Acepta peticiones desde Surco, para dar permisos. **Se reinicia** |
| `identity/keto`, `database`, `apps/vitral` | Dejan entrar a Surco |

No abre puertos ni toca Cloudflare: `*.litline.dev` ya llega.

## 1. Dar permiso al espejo

El token de GitHub de `litline` tiene que alcanzar también a `litline/surco`. En GitHub, *Settings → Developer settings → Fine-grained tokens*: si es de *Only select repositories*, añádelo. No cambia el token.

## 2. Crear los secretos

En la raíz de `xuty-dev`. Los valores son al azar y no se enseñan. `surco-vitral` ya existe: aquí solo se añade lo que falta.

```bash
umask 077
SECRET="$(openssl rand -hex 32)"
./sops-secret.sh -n hydra-client-ci-surco -N identity -l CLIENT_ID=ci-surco -l CLIENT_SECRET="$SECRET"
./sops-secret.sh -n actions-surco -N forgejo -l REGISTRY_USERNAME=ci-surco -l REGISTRY_PASSWORD="$SECRET"

SECRET="$(openssl rand -hex 32)"
./sops-secret.sh -n hydra-client-pull-surco -N identity -l CLIENT_ID=pull-surco -l CLIENT_SECRET="$SECRET"
printf '{"auths":{"registry.xuty.dev":{"auth":"%s"}}}' "$(printf 'pull-surco:%s' "$SECRET" | base64 -w0)" > /tmp/config.json
./sops-secret.sh -n registry-pull -N surco -t docker-registry -f config.json=/tmp/config.json
shred -u /tmp/config.json

SECRET="$(openssl rand -hex 32)"
./sops-secret.sh -n hydra-client-surco -N identity -l CLIENT_ID=surco -l CLIENT_SECRET="$SECRET"
SOPS_AGE_KEY_FILE="$PWD/age.key" ./sops-secret.sh -n surco -N surco --edit \
  -l OAUTH_CLIENT_SECRET="$SECRET" -l DATABASE_PASSWORD="$(openssl rand -hex 32)"
unset SECRET
```

## 3. Subir los manifiestos

Los secretos y los manifiestos van **en el mismo commit**: si falta uno, Flux no aplica esa capa.

```bash
git pull --rebase --autostash && git status --short
```

En menos de 10 minutos, Forgejo tiene el repositorio `xuty-lab/surco`. Hasta que haya imagen, el pod se queda en `ImagePullBackOff`, y es normal.

## 4. Publicar la primera versión

Con el repositorio ya en Forgejo, en la raíz de Surco:

```bash
git init -b main && git remote add origin https://git.xuty.dev/xuty-lab/surco.git
```

El commit tiene que empezar por `feat:` para que salga la versión 1.0.0. Al subirlo:

1. El flujo de Forgejo pasa las pruebas, crea la versión y publica `registry.xuty.dev/surco:1.0.0`.
2. La etiqueta llega a GitHub por el espejo, y su flujo publica `@litline/surco` en npm y `xutyxd/surco` en Docker Hub. Usa los secretos `NPM_TOKEN`, `DOCKERHUB_USERNAME` y `DOCKERHUB_TOKEN`.

## 5. Crear la base de datos

Una sola vez, cuando Flux ya haya creado el secreto. Hasta entonces Surco se reinicia.

```bash
PASSWORD="$(kubectl -n surco get secret surco -o jsonpath='{.data.DATABASE_PASSWORD}' | base64 -d)"
printf "CREATE ROLE surco LOGIN PASSWORD '%s';\nCREATE DATABASE surco OWNER surco;\n" "$PASSWORD" |
  kubectl -n database exec -i postgres-0 -- psql -U postgres -v ON_ERROR_STOP=1
unset PASSWORD
```

Las tablas las crea Surco al arrancar.

## 6. Darte permiso

Solo para el primer administrador. En una terminal, y déjala abierta:

```bash
kubectl -n identity port-forward svc/kratos-admin 4434:80 & kubectl -n identity port-forward svc/keto-read 4466:80 & kubectl -n identity port-forward svc/keto-write 4467:80 & wait
```

En otra, en la raíz de Surco, con tu usuario de Bia:

```bash
npm run grant-access -- xuty
```

## 7. Comprobar

```bash
kubectl -n surco get pods && curl -s https://surco.litline.dev/health-check
```

Después entra en `https://surco.litline.dev`, sube un disco y publícalo.

**Si la subida dice que Vitral no responde**, mira si su cuenta ya tiene perfil: la tarea que lo escribe pasa cada 10 minutos.

```bash
kubectl -n identity logs job/$(kubectl -n identity get jobs -o name | grep vitral-applications | tail -1 | cut -d/ -f2)
```
