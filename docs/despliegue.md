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
| `database` | Crea su usuario y su base de datos, con un Job |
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

SECRET="$(openssl rand -hex 32)"; DATABASE="$(openssl rand -hex 32)"
./sops-secret.sh -n hydra-client-surco -N identity -l CLIENT_ID=surco -l CLIENT_SECRET="$SECRET"
./sops-secret.sh -n postgres-surco -N database -l SURCO_PASSWORD="$DATABASE"
SOPS_AGE_KEY_FILE="$PWD/age.key" ./sops-secret.sh -n surco -N surco --edit \
  -l OAUTH_CLIENT_SECRET="$SECRET" -l DATABASE_PASSWORD="$DATABASE"
unset SECRET DATABASE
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

## 5. La base de datos

La crea el Job `postgres-surco` (`database/surco.yaml`) en cuanto Flux lo aplica. Hasta entonces Surco se reinicia. Las tablas las crea Surco al arrancar.

```bash
kubectl -n database logs job/postgres-surco
```

Se puede repetir sin perder nada. Para cambiar la contraseña, cámbiala en los dos secretos (`secrets/database/postgres-surco.yaml` y `secrets/surco/surco.yaml`), súbelos y borra el Job: Flux lo vuelve a crear.

## 6. Darte permiso

Los primeros administradores están en `access/administrators/administrators.json`, por su usuario de Bia. Una tarea les da su perfil cada 10 minutos, y nunca se lo quita a nadie: el resto de la gente se lleva desde Surco, en Administración.

Para no esperar:

```bash
kubectl -n identity create job --from=cronjob/app-administrators app-administrators-manual
```

### Quién puede subir

Subir música es un permiso aparte del catálogo. **Los perfiles creados antes de este cambio se quedan sin él:** un "Curador" sigue ordenando y publicando, pero no sube. Para devolvérselo, un administrador marca "Subir música" en ese perfil, en Administrar → Perfiles. Los administradores ya lo tienen.

## 7. Preguntar por la música

Opcional. Con `METADATA_CONTACT` en el entorno de Surco, los curadores pueden pedir el género y el año de un disco, y las recomendaciones saben qué artistas se parecen. Tiene que ser un correo o una página **de verdad**: Wikidata rechaza los inventados. Esa dirección la reciben MusicBrainz, Wikidata y ListenBrainz en cada pregunta, así que mejor una que no sea personal.

Con él, Surco también comprueba al subir si un artista es [el que ya está o solo se llama igual](diseno.md#dos-artistas-con-el-mismo-nombre): a ListenBrainz le llegan hasta 5 títulos de cada disco, aunque aún no esté publicado.

El servidor tiene que poder salir a `musicbrainz.org`, `query.wikidata.org` y `labs.api.listenbrainz.org`. Aprende 5 artistas cada 5 minutos, primero los más escuchados: con 1.000 tarda unas 17 horas, una sola vez, y los repasa a los 90 días.

## 8. Las aplicaciones

El flujo de Forgejo las compila cuando cambia `native/` y las publica en las versiones de GitHub. Necesita dos cosas, que ya están en los manifiestos:

- **La clave de Android**, en `secrets/forgejo/actions-surco.yaml`. La original está en `~/.config/surco`: **guarda una copia fuera del equipo**. Sin ella, quien tenga la aplicación no podrá actualizarla.
- **El token de GitHub del espejo**, el mismo del paso 1.

La de Linux necesita una versión de Vitral que deje a las aplicaciones conectar por QUIC.

## 9. Los logs y las métricas

Los logs no necesitan nada: el clúster ya recoge lo que escribe cada contenedor. Las métricas salen por otro puerto, el de `METRICS_PORT`, y solo entra VictoriaMetrics. Todo está en `xuty-dev`: la recogida en `observability/victoria-metrics/scrape.yml`, el panel "Surco" de Grafana y dos avisos por correo.

**Primero la imagen, después los manifiestos.** Si VictoriaMetrics pregunta a una versión de Surco sin métricas, a los 15 minutos llega el aviso `MetricsMissing`.

Qué significa cada cosa, en [Logs y métricas](monitoring.md).

## 10. Comprobar

```bash
kubectl -n surco get pods && curl -s https://surco.litline.dev/health-check
```

Después entra en `https://surco.litline.dev`, sube un disco y publícalo.

**Si no deja guardar, o la subida dice que Vitral no responde**, mira si la cuenta de Surco ya tiene perfil en Vitral: la tarea que lo escribe pasa cada 10 minutos, y antes tienen que existir los perfiles de Vitral, que crea la del paso 6.

```bash
kubectl -n identity logs job/$(kubectl -n identity get jobs -o name | grep vitral-applications | tail -1 | cut -d/ -f2)
```

## Traer de YouTube

Lo hace otro programa, `surco work`, con su propia imagen (`registry.xuty.dev/surco-work`), que sale en cada versión con la de Surco. Solo tiene una clave de subida: ni la base de datos ni la cuenta de Vitral. Necesita, en este orden (cómo se hace está en el README de `xuty-dev`, en *Surco: the links of YouTube*):

1. El permiso de `surco-work` en el registro. **Antes de subir Surco:** sin él, el flujo no puede publicar la imagen y no sale la versión.
2. La versión de Surco que ya la publica.
3. Una clave, hecha en Surco, en su secreto. Hasta entonces el pod espera, y después arranca solo.

Entra por el Service, sin pasar por Cloudflare, y por eso esa dirección está en `ALLOWED_ORIGINS`.
