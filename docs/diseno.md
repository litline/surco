# Surco: diseño de la v1

Estado, 2026-12-28: construidas las fases 1 a 5 y las [aplicaciones](#las-aplicaciones) de Linux, Windows y Android. Desplegado hasta la 4. De la [fase 0](#resultados-de-la-fase-0) falta acabar la prueba del móvil.

## 1. Qué es

Un Spotify privado, por invitación. La música se sube, se ordena, se publica y se escucha en Surco.

Un surco es la línea de un disco: la aguja la recorre y suena.

| Pieza | Quién la pone |
|---|---|
| Cuentas, login y permisos | Ory, con Bia |
| Guardar los ficheros, clasificarlos con etiquetas y carpetas, y mover los bytes | Vitral, sobre Block IO |
| Subir, fichas de autores y discos, publicación, escucha y copias en el dispositivo | **Este proyecto** |

**Vitral es una pieza de la instalación**, como PostgreSQL. Quien usa o administra Surco no entra en él ni necesita saber que existe.

**Hay un solo catálogo, común.** Suben y organizan quienes tienen ese permiso, y todos los invitados escuchan lo mismo. Cada uno tiene sus favoritos y sus listas.

**Fuera de la v1:** bibliotecas privadas, enlaces públicos, transcodificar, y letras.

**iPhone y Mac no son prioritarios.** No tienen aplicación propia, por lo que cuesta soportarla: ahí Surco [se instala desde el navegador](#instalar-desde-el-navegador), y solo se arregla lo que es pequeño.

## 2. Entrar y permisos

Se entra como en Vitral: OAuth2 con PKCE y las pantallas de Bia. El servidor guarda la sesión, y el navegador nunca ve los tokens.

El modelo de permisos es el mismo, sin espacios de nombres nuevos en Keto. Se reparten desde Surco, con la API de Bia (`/api/applications/surco`). En la aplicación se ven, pero no se cambian: se entra con el navegador, y la sesión de Bia se queda en él.

| Permiso | Deja | En Keto |
|---|---|---|
| Entrar | Escuchar lo publicado, y lo suyo: favoritos, listas y copias en el dispositivo | `Application:surco` → `use` |
| Catálogo | Ordenar, etiquetar, publicar y retirar. También cambiar carátulas y fotos | `Resource:surco/catalog` → `update` |
| Subir música | Traer canciones nuevas. Hace falta también el del catálogo, porque lo subido es un borrador que alguien tiene que ordenar | `Resource:surco/uploads` → `update` |
| Repartir perfiles | Invitar y quitar gente | `Application:surco` → `manageMembers` |
| Administrarlo todo | Todo lo anterior, y cambiar los perfiles | `Application:surco` → `configure` |

| Perfil | Deja |
|---|---|
| Oyente | Entrar |
| Curador | Entrar y el catálogo, sin subir |
| Quien sube | Entrar, el catálogo y subir música |
| Administración | Todo |

- **Tener cuenta no basta.** Sin `use`, Surco dice que falta la invitación.
- **Curar y subir son dos permisos.** Quien solo cura ordena y etiqueta lo que hay, pero no puede meter canciones: lo comprueba el servidor por el tipo y por el nombre del fichero, no solo la pantalla.
- **Un programa entra con una clave**, en `authorization: Bearer surco_…`, y con ella [solo puede subir y crear borradores](#subir-sin-pantalla).
- **Nada por disco ni por canción en Keto**, como en Vitral. Qué se ve lo dice la etiqueta `published`.
- Si Keto no responde, no entra nadie.

## 3. Surco y Vitral

### Una cuenta de servicio

Surco habla con Vitral como una máquina, sin nadie delante. Es el caso que ya describe la guía de Hydra de Bia:

| Dónde | Qué es |
|---|---|
| **Hydra** | Un cliente, `surco-vitral`, con *credenciales de cliente*, que solo sirve para Vitral (`audience`) |
| **Keto** | `ServiceAccount:surco-vitral`, con un perfil de Vitral que deja entrar y subir |
| **Vitral** | La dueña de todos los ficheros de Surco, con su cuota |

- **Es de la instalación, no de una persona.** Se configura una vez, al desplegar, con tres variables: `VITRAL_URL`, `VITRAL_CLIENT_ID` y `VITRAL_CLIENT_SECRET`. En Surco no hay ninguna pantalla para conectarla.
- **Nadie inicia sesión con ella.** La música no se ve en la web de Vitral. En su administración sale Surco, cuánto ocupa y su cuota, y nada más.
- **Solo alcanza lo suyo.** No puede ver ni tocar los ficheros de las personas que usen ese Vitral, ni ellas los de Surco.
- **No hay nada que renovar ni que guardar.** Surco pide un token con su secreto, lo usa 15 minutos y pide otro.
- **Puede tirar a la papelera, pero no vaciarla.** Un fallo de Surco se puede deshacer durante 30 días.
- **Se corta** quitándole el perfil en Keto: Vitral lo nota en 30 segundos.

Son dos clientes de Hydra distintos: `surco`, con el que entran las personas, y `surco-vitral`, con el que entra la máquina.

### Quién hace qué

```mermaid
flowchart LR
    curador([Curador]) -- sube, ordena, publica --> surco[Surco]
    oyente([Oyente]) -- escucha --> surco
    surco -- fichas, listas y sesiones --> postgres[(PostgreSQL)]
    surco -- cuenta de servicio --> vitral[API de Vitral]
    curador == bytes, WebRTC ==> transfer[Transferencias de Vitral]
    oyente == bytes, WebRTC ==> transfer
    transfer --> blockio[Block IO]
    surco -- login y permisos --> bia[Bia y Ory]
```

- **El navegador solo habla con la API de Surco.** Surco comprueba quién es y qué puede, y pide a Vitral un permiso firmado para esa persona y ese fichero.
- **Los bytes van directos** entre el dispositivo y el servicio de transferencias de Vitral. No pasan por Surco ni por el túnel de Cloudflare, y no hay puertos abiertos. El porqué está en la sección 5 del diseño de Vitral.

## 4. Dónde vive cada cosa

| Dónde | Qué guarda |
|---|---|
| **Vitral** | El catálogo: los ficheros, sus etiquetas y las carpetas `autor/disco` |
| **PostgreSQL de Surco** | La ficha de cada autor y disco (carátula, fecha, tipo), quién escucha y lo suyo |
| **El dispositivo** | Copias cifradas para escuchar sin red |

### Las etiquetas

Vitral propone etiquetas para cualquier fichero: el tipo, el año, las carpetas de origen. Surco sabe que es música, y escribe las suyas **al subir**, sin pasar por esas propuestas:

| Etiqueta | Ejemplo |
|---|---|
| `album-artist:` | `album-artist:<id>-Los Planetas`: de quién es el disco |
| `artist:` | `artist:<id>-Los Planetas`: quién suena en la canción. Una por cada uno, también los invitados |
| `album:` | `album:Una semana en el motor de un autobús` |
| `type:` | `type:album`, `type:ep`, `type:single`, `type:compilation` |
| `released:`, `year:`, `decade:` | `released:1998-04-13`, `year:1998`, `decade:1990`. Las dos últimas las pone Surco solo |
| `genre:` | `genre:indie`. Puede llevar varios |
| `disc:`, `track:` | `disc:1`, `track:3` |
| `kind:` | `kind:audio`, `kind:cover` |
| `published`, `week:` | Está publicada, y en qué semana: `week:2026-52` |
| `mood:`, `tag:` | Las que quiera el curador: `mood:noche`, `tag:directo` |

`album-artist:X` y `album:Y` juntas son un disco: tu `://autor/disco/canción`. El título es el nombre del fichero. La carátula lleva esas dos y `kind:cover`.

Van separadas para que un invitado no parezca autor del disco. En un recopilatorio, `album-artist:` es "Varios artistas".

- **Van en cada canción**, también lo que es del disco (tipo, fecha), porque Vitral solo clasifica ficheros. El curador lo escribe una vez, en el disco.
- **Una etiqueta es igual o no lo es.** Una regla no entiende "entre 1960 y 1969", y por eso existe `decade:`.
- **El año es el de la grabación, no el de la reedición.** Un recopilatorio de 2009 con canciones de 1965 es de 2009 como disco (`released:`), y cada canción es de los 60. Los ficheros suelen traer el de la reedición, así que Surco lo propone y el curador lo confirma. Para repasarlos basta preguntar por una década y reetiquetar en bloque.
- **Un remaster que suena distinto es otra canción**, en su disco y con `tag:remaster`.
- **Los géneros se eligen de los que ya hay.** Si uno sube "Pop", otro "pop español" y otro "Pop/Rock", "Pop de los 60" sale a medias.
- **Surco es el único que las escribe.** Van en inglés porque nadie las ve.
- **Un artista es su identificador, no su nombre.** `<id>` es su uuid en Surco, y el nombre va detrás solo para quien mire en Vitral, hasta donde quepa. Así [dos que se llaman igual](#dos-artistas-con-el-mismo-nombre) no se mezclan. En esta página se escribe solo el nombre, para que se lea.
- **Renombrar un artista es cambiar dos etiquetas y una carpeta**, no todos sus ficheros.
- **Una etiqueta no pasa de 64 letras**, contando `album:` o lo que lleve delante. Es el límite de Vitral. La que no cabe se corta, y lleva detrás un trozo de su identificador: `album:Una semana en el motor de...~3f2a91`. El nombre entero está en Surco.

### Las carpetas

Una carpeta de Vitral es una pregunta guardada sobre etiquetas. Surco crea las suyas al subir:

```
Catálogo                     kind:audio y published
├── Los Planetas ~0f1e2d     album-artist:Los Planetas o artist:Los Planetas
│   ├── Super 8              album-artist:Los Planetas y album:Super 8
│   └── Una semana en el...  album-artist:Los Planetas y album:Una semana...
└── Triana ~9a8b7c           album-artist:Triana o artist:Triana
    └── El patio             album-artist:Triana y album:El patio
Portada                      carpeta Catálogo
├── Pop de los 60            genre:pop y decade:1960
└── Para la noche            mood:noche
Borradores                   kind:audio, menos published
Carátulas                    kind:cover
```

- **La carpeta de un autor es todo lo suyo**: sus discos, y lo que canta en los de otros. Las de sus discos piden además que el disco sea suyo.
- **Cada carpeta hereda la regla de la de arriba.** Nada sin publicar puede salir de "Catálogo", por mal que esté lo de abajo.
- **`GET /api/folders` da el árbol entero**, con cuántas canciones hay en cada una: autores, y sus discos.
- **Vitral decide qué canciones hay, y Surco cómo se enseñan.** Las de un disco son las que están en su carpeta. Surco les pone el título, el orden y los artistas, que tiene en [su ficha](#lo-que-vitral-no-puede-guardar).
- **Para que un oyente vea una canción tienen que decirlo los dos:** está en la carpeta, y Surco la tiene publicada.
- **Una canción que aún está subiendo no está en ninguna carpeta.** Aparece al llegar entera.
- **Un disco vacío no se enseña** a los oyentes: es un borrador.
- **La carpeta de un artista lleva detrás un trozo de su identificador**, porque puede haber otro con su nombre. Los oyentes no la ven.
- **Dos discos de un autor con el mismo título** llevan algo detrás que los distingue: dentro de una carpeta los nombres no se repiten.

### Preguntar sobre las carpetas

Con todo etiquetado, una carpeta más unas etiquetas responden a casi cualquier filtro de música, y **Surco no escribe otro motor**:

| Pregunta | Regla |
|---|---|
| Colaboraciones de A y B | carpeta `A` **y** `artist:B` |
| Lo mismo, al revés | carpeta `B` **y** `artist:A` |
| Dónde aparece A sin ser suyo el disco | carpeta `A`, **menos** `album-artist:A` |
| Lo de A de este año | carpeta `A` **y** `year:2026` |
| Indie de los 90 que no sea en directo | carpeta `Catálogo` **y** `genre:indie` **y** `decade:1990`, **menos** `tag:directo` |

**Es un diagrama de Venn:** cada carpeta es un círculo, y preguntar es quedarse con lo que comparten. Las dos primeras dan lo mismo porque el círculo de A tiene *todo* en lo que suena A. Con solo sus discos, faltaría lo que canta en los de B.

### Las vistas de los curadores

"Pop de los 60" o "Para la noche" son **carpetas dentro de "Portada"**, que hacen los curadores y salen en Inicio. Funcionan con el Vitral de hoy:

- **Se llenan solas:** un disco nuevo que cumpla la regla entra al publicarse.
- **Nada sin publicar puede salir**, porque heredan de "Catálogo".
- **Vitral las protege:** renombrar una etiqueta no las rompe, y no deja borrar una que esté en uso.
- **Surco les añade** la imagen, el texto, el sitio en la portada y el orden de sus canciones.

**A medias:** la regla dice *qué* canciones, y Surco las ordena.

| Vista | Regla | Orden |
|---|---|---|
| Lo último publicado | Las semanas recientes: `week:2026-52` **o** `week:2026-51`... | Fecha de publicación |
| Lo más escuchado, de todo o de "Pop de los 60" | La que toque, o ninguna | Uno de los [rankings](#los-rankings) |

- **La semana va con su año en una sola etiqueta.** `year:` ya es el de la grabación, y las semanas no encajan con los años: el 1 de enero de 2027 es de la semana 53 de 2026.
- **Se piden varias semanas**, porque la actual empieza vacía cada lunes. Esta regla la mueve Surco, porque es siempre la misma.
- **No se acumulan.** Solo se preguntan las recientes, así que Surco borra las de hace más de 8 semanas: nunca hay más de 9 etiquetas `week:`. La fecha exacta sigue en la ficha.
- Las que dicen "de este año" las mantienen los curadores.

#### Los rankings

Una vista puede tener **tope** (hasta 500 canciones) y ordenarse por lo que hace la gente. Con la regla vacía son de toda la música, y con un filtro, de lo que cumpla:

| Orden | Qué cuenta |
|---|---|
| Lo más escuchado del mes | Escuchas de los últimos 30 días |
| Lo que escucha más gente | Personas distintas en 30 días, no veces: una sola no puede subir una canción |
| Lo que está subiendo | Oyentes de los últimos 7 días, menos los de una semana normal de las 4 anteriores |
| Las favoritas de todos | Cuánta gente la tiene en Favoritos |

- **Solo cuentan las canciones de dos personas o más.** Con pocos usuarios, una lista que ven todos diría qué escucha cada uno.
- **Salen en Inicio con 10 canciones o más.** Con menos no dicen nada. Los curadores las ven siempre en "Vistas de Inicio".
- **"Lo más escuchado", el de siempre, solo es un ranking si tiene tope.** Sin él ordena todas las canciones, también las que nadie ha puesto, como antes de que hubiera rankings.
- **Los cuatro de toda la música se ponen con un botón** en "Vistas de Inicio". No aparecen solos: decide un curador.
- **Descargadas, cambian solas**, porque se ponen al día como cualquier vista.

**Lo que no puede ser una carpeta:**

| Vista | Por qué | De dónde sale |
|---|---|---|
| Seguir escuchando | Depende de cada oyente | Surco |
| Lo que más pones: tus 30 canciones de los últimos 30 días, puestas dos veces o más | Lo mismo | Surco |
| Olvidadas: hasta 30 que pusiste cuatro veces o más, y llevan 60 días sin sonar | Lo mismo | Surco |
| Descubrimientos, y hasta cuatro mezclas | Lo mismo | [Surco](#recomendaciones) |
| Diez canciones elegidas y en un orden | No tienen nada en común | Una lista normal |

### Preguntar sin guardar

Para lo que un oyente filtra en Explorar no se crea una carpeta: serían infinitas. Se **pregunta sin guardarla**: `POST /api/files/search` de Vitral, con la misma regla y el mismo traductor a SQL.

- **Un oyente puede guardar su filtro** como lista inteligente. Vive en Surco, y no crea nada en Vitral.
- **Sin ningún filtro no se pregunta a Vitral:** es todo lo publicado, y Surco ya lo sabe. Con filtro se piden 1000 de una vez, y ordenadas por algo que no sea la fecha, todas: la primera por título puede ser la última que diga Vitral.
- **Las canciones llegan de 50 en 50,** al bajar, hasta 500. Al pulsar una suena al momento con las que hay, y las demás entran en la cola en cuanto llegan. Quien no pide una parte (`limit`, `offset`) las recibe todas, como antes.
- **Los artistas se buscan al escribir** (`GET /api/filters/artists`), 20 como mucho: pueden ser miles, y solo se ven unos pocos. Los demás filtros llegan sin ellos (`artists=false`).
- **Una lista larga se dibuja poco a poco,** 40 cada vez. Con 500 de golpe, un móvil se quedaba parado varios segundos.
- **El buscador de texto** (`search`) es para la caja de buscar, dentro de "Catálogo". No vale para lo anterior: mira trozos, y `album:D` trae también *Discovery*.

### Los artistas, por partes

Pedirlos todos cuenta las canciones de cada uno, y con ellas mira el catálogo entero. **La pantalla de Artistas ya no lo hace.** Empieza por cuatro filas de 20 como mucho (`GET /api/artists/highlights`):

| Fila | Qué cuenta |
|---|---|
| Los que más escuchas | Tus escuchas de los últimos 90 días. Solo la ves tú |
| En alza | Oyentes de los últimos 7 días, menos los de una semana normal de las 4 anteriores |
| Los más escuchados | Personas distintas en 30 días, no veces |
| Con música nueva | De quién son los últimos discos publicados |

Las de todos siguen las reglas de [los rankings](#los-rankings): solo cuenta quien tiene dos oyentes o más, y con menos de 5 artistas la fila no sale.

- **Debajo están todos, de la A a la Z, de 48 en 48.** Cada parte se pide con el último artista de la anterior (`after`), y no con cuántos van: así la última cuesta lo mismo que la primera, y publicar algo mientras tanto no repite ni salta a nadie.
- **Solo se cuentan las canciones de los que se van a ver.** También en Buscar, en Explorar y en la ficha de un artista.
- **Primero se buscan sus canciones y luego lo demás** (`THEIR_TRACKS`, en `seen.const.ts`). Si se escribe todo junto, PostgreSQL calcula mal, empieza por todos los discos y tarda más que antes.
- **Sin `limit` ni `after` llegan todos**, como antes: hay programas que usan `@litline/surco`.

Medido en un portátil, con PostgreSQL 17, 30.000 canciones, 3.000 artistas y 150 personas:

| | Antes | Ahora |
|---|---|---|
| Listado de artistas | 200 ms, 282 KB | **19 ms, 5 KB** cada parte |

### Lo que se recuerda

Los discos, los artistas, los filtros y lo que se busca en Explorar son iguales para todos. **Se preguntan una vez, y no una por persona:** el servidor los recuerda en memoria (`memory.service.ts`).

- **Se olvida al cambiar algo, no al rato.** PostgreSQL avisa cuando el cambio ya está guardado (`008-catalog-news.ts`), así que publicar o retirar se ve en la siguiente petición. Subir un disco no avisa: nadie lo ve todavía.
- **Los rankings pueden ir 5 minutos por detrás.** Lo que escucha la gente no avisa: no pararía.
- **Lo de cada persona no se recuerda:** favoritos, listas y lo último escuchado se preguntan siempre.
- **No es una vista materializada.** Con 30.000 canciones, refrescar una son 6 segundos en cada cambio, y cada petición seguiría yendo a la base de datos.
- **Medido** con 30.000 canciones y 1000 personas navegando a la vez, una pantalla cada 10 segundos cada una: de 19 segundos y casi 1000 peticiones fallidas, a unos 10 ms y ninguna.

### Cuántas carpetas aguanta

Una por autor y otra por disco son miles, y Vitral se atascaba ahí: para contar los ficheros de cada una, comparaba cada combinación de etiquetas con todas las carpetas. **Ya está cambiado** (commit `0fe9c63` de Vitral): para cada fichero, solo mira las que alguna de sus etiquetas puede abrir. Medido en un portátil, con los servicios de Vitral y PGlite, la base de datos de sus pruebas:

| Con 20.000 canciones y 2.500 carpetas | Antes | Ahora |
|---|---|---|
| Listar todas las carpetas | 22 s | **0,4 s** |
| Crear una | Lo mismo que listar | **0,4 s** |
| Abrir una, o dos cruzadas | 0,06 s | 0,06 s |

Crear una sigue contando todas. Subir de golpe 100 discos nuevos son unos 40 segundos solo en carpetas, y por eso se crean en segundo plano.

### Lo que Vitral no puede guardar

Una carpeta es un nombre y una regla. No tiene carátula, ni fecha, ni foto, y no se puede ordenar por ellas. Eso es la **ficha**, que vive en Surco y apunta a la carpeta:

- "Los discos de A por fecha de salida" y "lo último publicado" salen de las fichas.
- El tipo y la fecha están en los dos sitios: en la ficha para ordenar, y en las etiquetas para preguntar. Se escriben a la vez, y manda la ficha.
- **Cada canción también tiene la suya**, con el título, los artistas, el orden y lo que decía su fichero. Sin ella no se podría preparar un disco mientras sube, ni guardar un cambio con Vitral parado. Su título va además como nombre del fichero en Vitral.
- Las listas y los favoritos apuntan al fichero de Vitral.

**Un cambio son varias llamadas a Vitral**, y puede cortarse a mitad. Surco apunta lo que le queda y lo reintenta: al minuto, a los dos, a los cuatro, y como mucho una vez al día. Repetirlo no duplica nada. `published` es lo último que se pone, a todo el disco a la vez.

**El precio:** un oyente no ve el catálogo si Vitral no contesta. Tampoco podría sonar. Los curadores sí lo ven y lo cambian.

### Tablas

| Tabla | Qué guarda |
|---|---|
| `users`, `sessions` | Quién ha entrado y sus sesiones, como en Vitral |
| `upload_keys` | Las claves para subir sin pantalla: de quién son y su SHA-256, nunca la clave |
| `artists` | Nombre, qué lo distingue de otros que se llaman igual, carpeta de Vitral, foto y qué persona es |
| `former_artists` | Los que se juntaron con otro, para que su dirección siga llevando a alguien |
| `artist_names`, `memberships` | Las otras formas de escribir cada artista, y quién está en cada grupo |
| `albums` | Carpeta de Vitral, tipo (álbum, EP, sencillo, recopilatorio), fecha de salida, carátula, créditos, licencia, nota interna, estado, qué artistas están por confirmar y lo que le falta por escribir en Vitral |
| `files` | Todo lo que Surco tiene en Vitral, desde antes de su primer byte, y las etiquetas que le ha puesto |
| `tracks` | La ficha de cada canción, en su disco |
| `covers` | Carátulas ya reducidas |
| `activity` | Quién subió, publicó, cambió o invitó. Se apunta, y falta su pantalla |
| `views` | Las de Inicio: carpeta de Vitral, imagen, texto, sitio y orden |
| `plays` | Escuchas por canción, oyente y día |
| `favorites` | Las canciones favoritas de cada oyente |
| `playlists` | Sus listas. La que lleva un filtro se llena sola; la que no, tiene las canciones que le pongan |
| `playlist_tracks` | Las canciones de esas listas, en orden |
| `prints` | La huella de cada canción, y quién la ha dicho. Con ella se comprueba [lo que da otro dispositivo](#entre-dispositivos) |
| `artist_links` | Quién es cada artista en MusicBrainz, y qué géneros suele hacer. También si sus canciones parecen de varios |
| `artist_likes` | A qué otros artistas escucha quien escucha a cada uno, según ListenBrainz |
| `imports` | Los [enlaces de YouTube](#traer-de-youtube): quién lo pidió, cómo va y qué borradores salieron |
| `sharing` | Bytes de cada día, según de dónde llegaron. Solo sumas |

`favorites`, `playlists` y `playlist_tracks` son de cada persona y nunca tocan el catálogo. Una canción es de un solo álbum. Una suelta es un álbum de tipo sencillo.

## 5. Subir

### Los pasos

1. El curador elige ficheros, zips o una carpeta entera, o los suelta encima. Un zip se abre en el navegador y es como una carpeta.
2. **Su navegador los lee** antes de subir y propone los discos ya montados. No gasta servidor.
3. Empiezan a subir **mientras** revisa los datos.
4. Al confirmar, el álbum queda como borrador, con sus etiquetas y su carpeta en Vitral.
5. **Publicar** es otro botón. "Publicar todos" dice antes cuáles tienen avisos y qué artistas se van a crear, y ofrece publicar solo los que no tienen nada que mirar. Hasta entonces, ningún oyente recibe ni el título. Se puede pulsar sin esperar: el disco sale cuando llega su última canción.

### Qué se lee

| De dónde | Qué se saca |
|---|---|
| Dentro del fichero, con `music-metadata` | Título, artistas, artista del álbum, álbum, fecha, género, disco, número de pista, duración, licencia, carátula, y cómo suena: formato, kbps y kHz |
| La carpeta, si falta algo | `Artista/Álbum`, y [la carátula](#carátulas) |
| El nombre, si falta algo | `03 - Título` |
| El propio título, al limpiarlo | `Kase O - Libertad`: quién la canta y cómo se llama |

Vitral ya usa esa librería, pero se queda con cuatro datos: título, artista, álbum y duración. Surco los quiere todos.

### Lo que Surco sabe por ser de música

- **Agrupa por álbum y artista del álbum**, no por artista: un disco con invitados no se parte en cinco, y los recopilatorios quedan en "Varios artistas".
- **Las canciones sin etiquetas van con las de su carpeta** que sí dicen de quién es el disco, si se llama igual. Si aun así algo queda partido, cada canción se puede mover a otro de los discos por revisar.
- **Reconoce lo que ya existe.** "los planetas" es "Los Planetas", y tres canciones de un disco a medias se suman a él.
- **Avisa de lo raro:** falta la pista 4, hay dos pistas 7, no hay carátula, el fichero se llama de otra manera, o suena por debajo de 128 kbps o de 44,1 kHz.
- **Avisa de los años:** si la carpeta dice 1996 y las canciones 2000, se elige con un botón. 2000 suele ser cuando se copió el CD.
- **Junta los trozos:** si varias propuestas salen de la misma carpeta, son del mismo artista y no repiten pistas, propone juntarlas.
- **Pregunta por los artistas casi iguales**, del catálogo o de la misma subida: "«Extremeduro» sería un artista nuevo. ¿Es Extremoduro?".
- **Pregunta cuál es** cuando hay [varios artistas con ese nombre](#dos-artistas-con-el-mismo-nombre), y avisa cuando el disco no parece del que ya está.
- **Avisa de lo repetido:** el mismo fichero, o la misma canción en otro formato.
- **Se corrige en bloque:** el artista, el año o el género de todo un disco, o de varios discos, a la vez. El orden, arrastrando.
- **Se compara con MusicBrainz** antes de guardar: busca la edición que más se parece, sobre todo por lo que dura cada canción, y enseña las diferencias. Se aceptan una a una o todas. Las canciones que faltan, solo se dicen.
- **Un borrador dice qué le falta.** La nota interna y los avisos se leen en la lista del catálogo, y se puede filtrar por ellos. Los oyentes no reciben la nota.

### Limpiar los títulos

Muchos ficheros llevan en el título lo que no es el título. Medido con 2.123 canciones reales, Surco arregla solo una de cada cuatro.

| Limpieza | Ejemplo | Sola |
|---|---|---|
| Sin título: el del fichero | `Track1` | Sí |
| Título repetido en casi todo el disco: el del fichero | `Extremo.Duro.Grandes.Exitos`, 15 veces | Sí |
| Webs y publicidad | `… - www.sitio.com`, `(Official Video)` | Sí |
| Guiones bajos | `Los_Peliculistas` | Sí |
| Número delante | `01. Caramelo` | Sí |
| Artista en el título | `Zarman - En la ciudad`, `Los 400 golpes - Nega`, `Tosko "Sonar"` | Sí |
| Títulos cortados a 30 letras | `…de jacques me`, con el resto en el nombre del fichero | Sí |
| Otro nombre (aka) | `Kami aka Kiki Sound`: la canción, o el disco, es de Kami, y [pregunta si son la misma persona](#quién-es-quién) | Sí |
| Más completo en el fichero | `corazon` y `Tu corazón` | No |
| Usar los nombres de los ficheros | Como si nadie hubiera escrito los títulos | No |
| Invitados a Artistas | `(con Zatu y Shotta)` | No |
| Separar artistas | `Green Valley & Kamikaze`, si ya se conoce a uno. Si los dos juntos son un artista del catálogo, no | No |
| Productores a Créditos | `[prod. Acción Sánchez]` | No |
| Mayúsculas | `LAS PIEDRAS DEL CAMINO`, y como se escribe en español | No |
| Artistas del catálogo | `Kase O` es `Kase.O` | No |

- **Si la canción no dice quién la canta, se mira el nombre del fichero:** `Puedo - El Chojin.mp3`. En una carpeta de 69 canciones sueltas, 41 lo sacaron de ahí.
- **Mira el disco entero.** Lo que en una canción puede ser su título, repetido en casi todas es un error. `4 minutos` y `Sevilla - Parte 2` se quedan como están.
- **Lo dudoso no se toca:** se dice, para que alguien lo mire.
- **Todo se puede deshacer.** Cada canción recuerda cómo venía (`raw`) y cómo la dejó la limpieza (`auto`). Lo que ya no es como `auto` lo ha escrito alguien a mano, y ninguna limpieza lo cambia.
- **Buscar y reemplazar**, también con expresiones regulares, y **patrones** como `%pista%. %artista% - %título%`, del título o del nombre del fichero. Se ve cómo quedará antes de aceptarlo.
- **También en los discos que ya están en el catálogo.** Ahí no se limpia nada solo.

Las reglas están en `src/music/clean-songs.function.ts`. No se pregunta a ninguna web. Para el género y el año sí se puede, y solo si se configura: [Etiquetas que faltan](#etiquetas-que-faltan).

El fichero no se toca: lo corregido vive en las etiquetas y en la ficha, no dentro del audio.

### Etiquetas que faltan

Sin género ni año, Surco sabe poco de una canción. "Repasar etiquetas", en Catálogo, enseña los discos a los que les falta algo, primero los publicados. Solo lo ve quien tiene el permiso del catálogo.

- **Surco pregunta y el curador decide.** Propone el disco que ha encontrado, con su enlace, su fecha y hasta 6 géneros. Nada se guarda sin pulsar.
- **Solo se rellena lo que falta.** Lo que alguien escribió no se toca.
- **Si el disco tiene fecha y sus canciones no tienen año**, un botón se lo pone a las que falta, aquí y al editar el disco. No lo hace solo: en una reedición o un recopilatorio, el año de las canciones es otro.
- **El género se escribe como en el catálogo:** `hip hop` es el `Hip-Hop` que ya hay.
- **Se reconoce por las canciones, no solo por el título.** Un disco vale si coincide su título, o si está dentro más de la mitad de sus canciones, y al menos tres. Los recopilatorios no valen así.

| De dónde | Qué da | Licencia |
|---|---|---|
| [MusicBrainz](https://musicbrainz.org/doc/MusicBrainz_API) | Disco, tipo, fecha y géneros | Datos básicos CC0. Los géneros, CC BY-NC-SA |
| [Wikidata](https://query.wikidata.org) | Géneros del artista | CC0 |
| [ListenBrainz](https://labs.api.listenbrainz.org) | De quién es una canción, y artistas parecidos | Abierta. Es un servicio de pruebas y puede cambiar |

- **Sale el nombre de artistas, discos y canciones. Nunca quién escucha, ni ningún fichero.** También al subir, antes de publicar: hasta 5 títulos de cada disco cuyo artista ya está en el catálogo, para saber [si es el mismo](#dos-artistas-con-el-mismo-nombre).
- **Hace falta `METADATA_CONTACT`,** un correo o una página de quien lleva el servidor: lo piden MusicBrainz y Wikidata. Sin él no se pregunta nada, y lo demás funciona igual.
- **Una pregunta cada 2 segundos a cada uno**, como mucho: piden no pasar de una por segundo. MusicBrainz rechaza muchas cuando está cargado, así que se intenta hasta 8 veces, cada vez con más espera: buscar un disco puede tardar medio minuto. Si pide esperar más de 30 segundos, se deja.
- **Los artistas se aprenden poco a poco**, 5 cada 5 minutos, y se repasan a los 90 días.

### Quién es quién

Un artista puede tener varios nombres, y son dos casos distintos:

| Caso | Ejemplo | Cómo queda |
|---|---|---|
| Otra forma de escribir el mismo nombre | `Kami` es `Kamikaze` | Un solo artista. Lo que se sube como `Kami` es de Kamikaze |
| Otro proyecto de la misma persona | Kamikaze, cuando pincha, es `Kiki Sound` | Dos artistas enlazados. Cada disco lo firma quien lo firma |

Además, un artista **forma parte de** grupos: Kamikaze, de CPV. Todo se escribe en su ficha, en "Nombres y grupos".

- **Enlazar no toca Vitral.** Solo está en Surco, y se quita igual que se pone.
- **La misma persona es un conjunto**, no parejas: si A es B y B es C, los tres lo son. A quien se quita sigue enlazado con los demás que se quitan.
- **Lo que se confirma al subir siempre enlaza.** Si el segundo nombre no estaba en el catálogo, se crea sin música: sus discos los firmará él.
- **Quien tiene enlaces, grupos u otros nombres no se borra** al quedarse sin música. Si vuelve, sigue siendo quien era.
- **Buscar uno encuentra a los otros**, detrás. En Explorar se elige si cuentan todos sus nombres (`everyName`), y también sirve para una vista de Inicio o una lista. Cuando cambia quién es quién, esas vistas se vuelven a escribir en Vitral.
- **Un grupo no suma las canciones de sus componentes**, ni al revés: solo lleva de una ficha a otra.
- **Juntar dos artistas no se puede deshacer.** Pasa cuando el otro nombre ya era un artista: sus discos, canciones, foto, enlaces, vistas y listas pasan a este, y sus canciones se vuelven a etiquetar. Se avisa antes. La dirección de su ficha lleva a la nueva.
- **La carpeta del que desaparece** se borra en la limpieza de la noche, cuando ya no queda ningún disco por escribir: hasta entonces puede tener los suyos dentro.
- **Los oyentes no ven a quien no tiene nada publicado**, tampoco como otro nombre o como grupo.

### Dos artistas con el mismo nombre

Hay varios Nirvana. Cada uno es un artista aparte, con su ficha, su foto y sus recomendaciones. Lo que los separa para la gente es un texto corto, "Qué lo distingue": un país, una época o un estilo. Se ven como `Nirvana` y `Nirvana (Reino Unido)`.

| Cuándo | Qué hace Surco |
|---|---|
| Se escribe un artista, del disco o invitado | Enseña los que hay con su foto, discos, géneros y años, y siempre ofrece "Otro artista que se llama igual" |
| Hay varios con ese nombre | Propone el más probable y pregunta. **El disco no se publica hasta que alguien lo diga** |
| Hay uno, pero el disco no parece suyo | Avisa. No impide publicar |
| Ya se mezclaron | "Separar discos", en su ficha, pasa los que se marquen al otro. Se puede deshacer |

- **El más probable** es el que ya ha tocado con los demás artistas del disco. Si no lo ha hecho ninguno, el que más canciones tiene.
- **No parece suyo** si ListenBrainz dice que esas canciones son de otro, o si no comparte ningún género y hay más de 20 años entre ellos.
- **Con `METADATA_CONTACT`, Catálogo dice qué artistas parecen varios:** aquellos de los que dos canciones o más son, fuera, de otro que se llama igual.
- **Sin pantalla es igual:** lo que llega de [un terminal](#subir-sin-pantalla) o de [YouTube](#traer-de-youtube) y no está claro queda como "Artista por confirmar", y se puede filtrar por ello.
- **Escrito entero siempre es uno:** `Nirvana (Reino Unido)`, también dentro de un fichero, es ese y no otro.
- **Límite: dos que se llaman igual en la misma canción** solo quedan separados si se escriben enteros.
- **Al actualizar desde una versión anterior**, el primer arranque cambia las etiquetas de Vitral, dos por artista, y sigue donde se quedó si se corta. Las carpetas cambian de nombre cuando se vuelve a escribir algo suyo.

### Que no se pierda nada

Las subidas son las de Vitral: por partes, varias a la vez, y siguen tras un corte o al volver a abrir la página. La cola que las mueve ya recibe de fuera la API con la que habla, así que Surco le da la suya.

- **El identificador se conoce desde el principio** y no cambia al terminar. Surco lo apunta antes de que suba el primer byte.
- **Cada noche, a las 4, se comparan las dos listas**, y también con un botón. Las canciones que no están en ningún disco salen en "Sueltos". Las que Vitral ya no tiene se marcan y dejan de ofrecerse.
- **Elegir otra vez la misma carpeta** solo sube lo que falta: cada fichero se reconoce por su sitio, nombre, tamaño y fecha.
- **Se ve cuánto ocupa la música y cuánto queda.** Vitral se lo dice a cualquier aplicación en `GET /api/quota`. Con una versión de Vitral que aún no lo tenga, solo se ve lo que ocupa. Empieza en los 20 GB de cualquiera, y se cambia en su administración.

### Subir sin pantalla

`surco upload <carpeta>` hace lo mismo que la pantalla, con el mismo código de `src/music/`: abre los zips, propone los discos, escribe los avisos y sube las canciones directamente a Vitral, por WebRTC. Cómo se usa está en [Development](development.md#upload-from-a-terminal).

- **Todo queda en borrador.** Los avisos que el catálogo no puede volver a calcular van a la nota interna. Las carátulas las elige alguien después.
- **La clave se crea en "Subir música"** y solo se enseña una vez. Vale 90 días, se borra cuando se quiera, y cada persona puede tener 10.
- **Con ella solo se puede** traer ficheros, crear discos nuevos y leer los nombres del catálogo. Lo demás contesta 403, también lo que se añada mañana: la lista de lo permitido está en `key-routes.const.ts`. No puede publicar, cambiar un disco que ya existe ni decir quién es quién.
- **Nunca puede más que su dueño:** sus permisos se miran en cada petición. En los registros sale qué clave fue.
- **Repetirla no sube nada dos veces**, y sigue lo que quedó a medias.

### Traer de YouTube

Se pegan enlaces en "Subir música" → "Traer de YouTube", y un programa aparte (`surco work`) los trae de uno en uno. Cómo se pone en marcha está en [Development](development.md#bring-from-youtube).

| Enlace | Qué sale |
|---|---|
| Una lista, también si se comparte un vídeo desde dentro de ella | Un disco, y cada vídeo es una canción. 200 como mucho |
| Un vídeo con marcas de tiempo, en la descripción o en capítulos | Un disco, cortado por esas marcas. Se usa lo que nombre más canciones |
| Un vídeo sin marcas | Una canción |
| Una mezcla automática (`list=RD…`) | Solo su vídeo: no se acaban nunca |

- **Surco no descarga nada.** Solo guarda la cola. Quien descarga no tiene ni la base de datos ni la cuenta de Vitral: entra con una [clave](#subir-sin-pantalla), así que solo puede crear borradores.
- **El sonido no se vuelve a comprimir:** se corta y se etiqueta. Se elige AAC antes que Opus porque suena en todos los dispositivos.
- **La carátula** es el centro de la imagen del vídeo. La nota dice de dónde viene y qué vídeos de la lista no se han podido traer.
- **La licencia se apunta en el disco.** Si el vídeo no la dice, la nota pide comprobarla antes de publicar. YouTube no deja descargar sin su permiso o el de quien tiene los derechos: eso lo decide quien pega el enlace.
- **Va despacio y sin cuenta.** Si YouTube dice que es demasiado, espera media hora. No intenta esquivarlo.
- **Repetirlo no sube nada dos veces:** del mismo vídeo salen los mismos ficheros.
- **Lo que se queda a medias** lo vuelve a coger a los 10 minutos, y a la tercera se da por fallado.
- **Sin leer:** las listas de canciones que están en un comentario, y las que dicen cuánto dura cada una en vez de dónde empieza.

### Carátulas

La original se guarda en Vitral, como un fichero más, sin tocarla. El navegador del curador la reduce a dos tamaños (96 y 512 px, WebP; o JPEG donde el navegador no sabe hacerlo, como Safari y la aplicación de Linux), y esas van a PostgreSQL. Son pocos KB cada una y así no hay otro volumen que copiar. Llegan por HTTP, detrás de la sesión.

Medido con 11 carátulas, de media:

| | 0,85, hasta la 1.13 | 0,75 |
|---|---|---|
| 512 px | 60 KB | 40 KB |
| 96 px | 3,9 KB | 2,9 KB |

- **Una imagen pequeña no se agranda:** solo pesaría más.
- **Las que ya estaban se quedan como están.** Para rehacer una hay que volver a elegirla.
- **La original no se comprime:** en WebP a 0,9 solo ahorraba un 8 %, y los oyentes nunca la descargan.

Al subir, se mira en la carpeta del disco, en sus subcarpetas y dentro de la primera canción:

- **Gana la que se llama** `front`, `frontal`, `cover` o `folder`, al principio o al final. `back`, `trasera`, `cd`, `inlay` e `inside` no valen. Entre varias, la más grande y cuadrada.
- **La misma imagen en dos discos no es de ninguno:** suele ser el icono de un programa. No se elige sola, y se avisa.
- **Se puede elegir otra** de las encontradas, con su tamaño a la vista.

### Retirar y borrar

- **Retirar** un álbum o una canción lo esconde a los oyentes, y le quita `published`. Se vuelve a publicar cuando se quiera.
- **Borrar** lo manda a la papelera de Surco y a la de Vitral a la vez. Se puede recuperar durante 30 días.

## 6. Escuchar

### El camino

```mermaid
sequenceDiagram
    participant O as Navegador del oyente
    participant S as Surco
    participant V as API de Vitral
    participant T as Transferencias de Vitral
    O->>S: Quiero oír esta canción
    S->>S: ¿Tiene sesión y `use`?
    S->>V: Permiso para este fichero y este oyente
    V-->>S: Permiso firmado, 5 minutos, y sus etiquetas
    S->>S: ¿Tiene `published`?
    S-->>O: Permiso firmado
    O->>T: Dame la parte 0, la 1... (WebRTC)
    T-->>O: Bytes, con su SHA-256
```

La conexión se abre igual: el navegador da su descripción a Surco, Surco se la pasa a Vitral y vuelve con la respuesta.

### Recomendaciones

Explorar propone música que cada persona no ha escuchado. Todo se calcula en el servidor de Surco (`src/server/taste/`), con PostgreSQL y memoria: no hay otro servicio, ni modelos que entrenar.

**De dónde sale:**

| Dato | Qué dice |
|---|---|
| Escuchas | Lo que más gusta. Pesan la mitad cada 90 días, y la décima vez dice menos que la segunda |
| Favoritas y listas propias | Una favorita vale más que varias escuchas. Estar en una lista, algo menos |
| Géneros, estados, etiquetas y década | A qué se parece una canción. Lo que tienen pocas dice más |
| [Quién es quién](#quién-es-quién) y las colaboraciones | Artistas que van juntos |
| Lo que escucha la gente de Surco | Dos artistas van juntos si los escuchan las mismas personas, dos como mínimo |
| Artistas parecidos de ListenBrainz | Lo mismo, pero con mucha más gente. Es lo que ayuda cuando aquí hay pocos oyentes. Se busca por quién es cada uno: por el nombre, solo si nadie más se llama así |

**Cómo se decide:**

1. Un **mapa** común con las canciones y qué artistas están cerca. Se rehace cada 30 minutos, sin que nadie espere.
2. El **perfil** de cada uno: cuánto le gusta cada artista y cada palabra.
3. Sus artistas se juntan en **hasta cuatro gustos**. De cada uno sale una mezcla.
4. Cada canción tiene una **nota**: el artista (55 %), las etiquetas (30 %), el azar del día (10 %) y cuánta gente la escucha (5 %).
5. Se **reparte**: si el 30 % de lo que escuchas es flamenco, cerca del 30 % de lo propuesto también. Sin esto, el gusto principal se lo queda todo.

| Qué sale | Cómo es |
|---|---|
| Descubrimientos de hoy | 30 canciones que no has puesto nunca, 2 por artista como mucho, y 10 como mucho de artistas que ya conoces |
| Mezclas 1 a 4 | Una por gusto: mitad lo que ya te gusta, mitad lo que se le parece |
| Discos que no has escuchado | Hasta 20, dos por artista |
| Porque escuchas a… | Artistas cercanos a tres de los tuyos |
| Más como esta | En el menú de cada canción |
| Tu perfil de música | Tus artistas, géneros y décadas. Solo lo ve su dueño |

- **Cambian una vez al día**, no cada vez que se abre: la lista de la mañana sigue ahí por la tarde.
- **Quien acaba de llegar** ve lo que más se escucha, variado. En cuanto pone algo, se rehace cada 10 minutos hasta tener 5 artistas.
- **Lo que escucha una sola persona no cuenta para los demás:** diría quién es.
- **Lo que se retira desaparece al momento**, aunque el mapa sea de antes.

**Por qué este método.** Los que mejor quedan con muchos datos, como [EASE](https://arxiv.org/abs/1905.03375), aprenden de miles de personas. Con unas decenas, casi todas las canciones las ha puesto una o ninguna, y no hay de dónde aprender. Además invierten una matriz de canciones por canciones, que pararía Node. Los modelos que [escuchan el audio](https://arxiv.org/html/2604.23077v1) sirven para lo que nadie ha puesto, pero piden otra máquina, y las etiquetas ya hacen parte de ese trabajo. Con cientos de oyentes activos merece la pena volver a mirarlo. Repartir según los gustos es la [recomendación calibrada](https://arxiv.org/html/2507.02643v1), y que lo popular pese poco evita proponer a todos lo mismo, un [sesgo ya estudiado](https://arxiv.org/abs/2007.12230).

#### Saber si gustan

Cada canción que suena se cuenta con el sitio donde se eligió: un disco, una lista, lo descubierto, una mezcla, "Más como esta"… También se cuenta si se dejó antes de 30 segundos. **Se cuenta sin decir quién ni qué canción**: solo sirve para comparar unos sitios con otros. Las recomendaciones todavía no usan lo que se deja.

Si lo recomendado se deja mucho más que un disco, hay que cambiar algo. Qué mirar y qué tocar está en [Logs y métricas](monitoring.md#what-to-adjust-with-it).

#### Resultados

Con datos **inventados**: 30.000 canciones, 1.500 artistas y 150 personas. A cada una se le esconden artistas que le gustan, y se mira cuántas de las 30 canciones son de ellos. Sirve para comparar métodos, no para saber cuánto acertará con gente de verdad.

| Método | De artistas escondidos |
|---|---|
| Al azar | 0,8 % |
| Lo más escuchado | 4,1 % |
| Surco, solo con géneros | 5,9 % |
| Surco, con géneros y artistas parecidos de fuera | 11,5 % |
| Surco, con todo | 13,6 % |
| Surco, con géneros y lo que escucha la gente de aquí | 18,1 % |

- El 93 % de las listas trae al menos una canción de un artista escondido.
- **Los datos de fuera bajaron el acierto cuando aquí ya había 150 personas** (de 18,1 % a 13,6 %), y lo subieron cuando no había nadie. En los datos inventados son muy ruidosos. Con uso real hay que comprobarlo, y quizá darles menos peso cuando haya gente.
- Hacer el mapa cuesta unos 0,25 s, y lo de cada persona, 73 ms al día.

### Partes pequeñas

Vitral mueve partes de 16 MiB y no da una por buena hasta tenerla entera y comprobada. Para descargar va bien; para darle al *play*, no. Medido con su servicio de transferencias, en una línea simulada de 11 Mbps (la de un móvil en las pruebas de Vitral) y 40 ms de ida y vuelta:

| | 256 KiB | **64 KiB** |
|---|---|---|
| Empezar un MP3 o un AAC | 0,3 s | **0,1-0,3 s** |
| Saltar lejos, MP3 o AAC | 0,6-0,8 s | **0,2-0,5 s** |
| Saltar lejos, FLAC, en Chrome | 1,0-1,2 s | **0,3-0,5 s** |
| Saltar lejos, FLAC, en Firefox | 2,8-4,1 s | **2,2-2,3 s** |

Con una sola parte para toda la canción, un MP3 de 7 MB tarda 5,6 s en empezar.

**Se usan 64 KiB.** En FLAC, Firefox busca el sitio tanteando por mitades, y cada tanteo es un viaje. Solo pasa al saltar a una zona que aún no ha llegado.

El tamaño de la parte va dentro del permiso firmado, y el servicio de transferencias usa el que diga. Solo tiene que poder elegirlo la API. Las subidas siguen con 16 MiB.

### El reproductor

- **Un `<audio>` normal**, que pide `/audio/<canción>`. Lo contesta un *service worker* con trozos (`Range`), que pide a la página, que es quien tiene la conexión. Antes de pedir nada fuera, la página mira [en el dispositivo](#7-en-el-dispositivo-cifrado).
- **Saltar a mitad** trae las partes de ahí y olvida lo que se estaba adelantando. Solo se adelanta cuando se lee seguido.
- **Las dos siguientes canciones se adelantan** enteras, cuando la actual ya lo está.
- **Dos `<audio>`**, con la siguiente ya preparada. En Android arranca 0,6 s antes de que acabe la actual: si no, [corta la red](#el-móvil-se-para-al-cambiar-de-canción). En los demás no se pisan.
- **Pantalla de bloqueo y auriculares**, con la API Media Session.
- **Cola, aleatorio y repetir.** La cola vive en el dispositivo, y se borra al cerrar sesión.
- **Solo suena una pestaña.** Al darle al *play* en otra, la primera se para.
- **Una escucha cuenta** a los 30 segundos, o a la mitad si la canción es más corta.
- **Plan B**, si el *service worker* no aguanta: la canción entera en memoria, empezando más tarde.

**Suena tal cual se subió:** MP3, AAC, FLAC, Ogg, Opus y WAV. Lo que el navegador no sepa abrir se dice al subir, no al darle al *play*.

### Lo que hay que respetar

- **Si la red cambia de puerto en cada llamada** (CGNAT, sobre todo en móviles), Vitral busca la conexión probando puertos al azar. Tarda entre 1 y 5 segundos la primera vez. Falta probarlo con una operadora real.
- **Si aun así no deja conectar, llega muy despacio**, por [un relay](#el-relay), y se dice.
- **Surco no deja sin sitio a Vitral.** Su servicio admite 120 conexiones. Surco da 4 a cada oyente y 12 más a un curador mientras sube. Vitral no deja pasar de 16 por persona, y entre todos comparten las 80 de quien viene sin cuenta de Vitral.
- **Un oyente puede ver la IP pública de tu casa.** Es lo que tiene ir directo. Por eso, solo con invitación. Y otro oyente puede ver la tuya, si [se comparte entre dispositivos](#entre-dispositivos).
- **Quitar el acceso** para lo que suena en cuanto Surco lo nota: al contar la escucha, o al pedir otra canción. En la prueba, 29 segundos.

### Entre dispositivos

Quien ya tiene una canción guardada se la da a quien la pide, para que no salga todo del servidor. Con 100 oyentes y un solo servidor, lo que se agota antes son sus conexiones.

```mermaid
sequenceDiagram
    participant B as Quien quiere oírla
    participant S as Surco
    participant A as Quien ya la tiene
    A->>S: Estoy aquí, y tengo estas canciones
    B->>S: Quiero oír esta canción
    S-->>B: Permiso, cuántos la tienen y su huella
    B->>S: Mi descripción de WebRTC
    S->>A: ¿Se la das?
    A-->>S: La suya
    S-->>B: Y ya se conocen
    A->>B: Las huellas de las partes, y las partes
```

- **Surco sabe quién tiene qué**, así que no hace falta Kademlia, que resuelve justo no tener a quién preguntar. Vive en memoria: es lo que hay abierto ahora.
- **Primero, el de la misma casa.** Surco ve desde qué dirección sale a internet cada dispositivo, y pide antes a uno que salga por la misma. Entre ellos, WebRTC va por la red de dentro, sin salir a internet. La dirección solo está en memoria mientras el dispositivo sigue abierto. Hay operadoras que juntan muchas casas en una: solo cambia el orden. Si uno sale por IPv6 y el otro por IPv4, no se nota que están juntos.
- **Android pide permiso** para llegar a la red local desde su versión 17. La aplicación solo lo pregunta cuando el otro parece estar en ella.
- **Nadie espera por esto.** Mientras se busca un dispositivo, lo que se está oyendo sale del servidor. Si el otro se va, tarda, o da menos de 128 KB/s, sigue el servidor por donde iba.
- **Nadie puede colar otro audio.** La huella de una canción es el SHA-256 de los de sus partes. La dice quien la ha traído entera del servidor, y vale si la dice un curador o coinciden dos personas. Hasta entonces, esa canción solo sale del servidor.
- **Hace falta permiso igual.** Surco no pone en contacto a nadie por una canción que no pueda oír.
- **Encendido por defecto**, con un aviso la primera vez y su interruptor en Ajustes. Apagado, ni se da ni se recibe, y así ningún oyente ve esa IP.
- **Lo paga quien lo da**, así que un móvil solo da con wifi, y nadie con el ahorro de datos puesto. Da como mucho a 3 a la vez, y desde una sola pestaña.
- **La aplicación de Linux no participa**: no tiene WebRTC.
- **Se mide** en Administrar: cuánto llega de otros, del servidor y por el relay. Las cifras las manda cada dispositivo, así que sirven para decidir, no para fiarse de ellas a ciegas.

### El relay

Cuando WebRTC no abre tres veces seguidas, la web baja [iroh](https://iroh.computer) compilado para el navegador (850 KB) y pide las partes por un relay suyo, como la aplicación de Linux. Va cifrado de extremo a extremo. Cada minuto vuelve a probar lo directo, y las subidas no lo usan.

**Es un último recurso, no una solución.** Los relays públicos son gratis, no prometen nada y dan 43 KB/s **a todos juntos**, porque el límite es de la conexión del servicio de Vitral con el relay. Un FLAC necesita unos 125 KB/s; uno de 30 MB tarda 12 minutos.

| Relay | Velocidad |
|---|---|
| Público, Estados Unidos | 43 KB/s |
| Público, Europa | 43 KB/s |
| Propio y sin límite, en local | 5-8 MB/s |

**Decidido: se queda el público.** Uno propio no sería lento, y Vitral ya admite otros en `RELAY_URLS`, pero necesita un puerto abierto en casa, porque por Cloudflare no puede ir audio.

### Las aplicaciones

Para Linux, Windows y Android, en `native/`, copiadas de Vitral. Son una ventana con la misma web: una versión nueva de Surco no obliga a instalar nada. Solo se publican instaladores nuevos cuando cambia `native/`.

| | Linux | Windows | Android |
|---|---|---|---|
| Conexión | **QUIC**: su motor, WebKitGTK, no tiene WebRTC | WebRTC | WebRTC |
| Instalador | AppImage y deb | exe | apk, desde Android 14 |
| Descargado | **Hasta 1 GB** entre todo: es el tope del motor | Lo que quepa | Lo que quepa |
| Con la pantalla apagada | — | — | Sigue sonando y descargando, con un aviso del sistema |

- **Se entra con el navegador de siempre**, no dentro de la ventana, así que la contraseña no pasa por la aplicación.
- **La ventana solo abre Surco.** Los demás enlaces van al navegador, y la página solo puede usar una lista corta de cosas del equipo.
- **Los instaladores están en GitHub.** Surco pregunta cuáles hay y los enlaza en la portada y en el menú de la cuenta, si `INSTALLERS_REPOSITORY` dice dónde. Nunca los sirve él.
- **Se abren en otra pestaña.** Brave solo pregunta ahí si se guarda un archivo que puede ser peligroso, que es lo que dice de cualquier instalador.
- **No se actualizan solos, pero avisan.** Dentro de la aplicación, si hay un instalador más nuevo para ese sistema, una línea bajo la cabecera lo dice y lo descarga con el navegador de siempre. Se puede cerrar, y vuelve con la versión siguiente. Lo hace la web, así que también avisan las que ya están instaladas.
- **Ajustes dice las versiones** de la web que está abierta, del servidor y de la aplicación. Si las dos primeras no coinciden, ofrece recargar. Si hay una aplicación más nueva, ofrece descargarla, aunque se haya cerrado el aviso.
- **El AppImage se apunta solo en el menú** cada vez que se abre, con su icono: es un fichero suelto y nadie más lo hace. Si se borra, desaparece del menú. Si se mueve, basta con abrirlo una vez.

### Instalar desde el navegador

Para quien no tiene instalador, como un Android anterior al 14, un Mac o un iPhone, y para quien no quiere descargar un archivo. Es la misma web en su propia ventana, con su icono, y no hay que actualizarla nunca.

| | Cómo se instala | Qué no tiene |
|---|---|---|
| Chrome, Brave, Edge y los que salen de Chrome | Un botón en Surco | En Android: los widgets, Android Auto y descargar con la pantalla apagada |
| Otros navegadores de Android | Surco dice en qué menú está | Lo mismo |
| Safari, en Mac (desde la 17) | Surco dice los pasos: Archivo → Añadir al Dock | — |
| iPhone y iPad | Surco dice los pasos: Compartir → Añadir a pantalla de inicio | Descargar si no se está viendo |

- **Cada dispositivo ve lo suyo**, en la portada y en «Instalar la aplicación» del menú de la cuenta. Si puede con el instalador, va primero. A un Android anterior al 14 no se le recomienda el apk, porque no podría instalarlo.
- **Un acceso directo no para la música.** Buscar, Tuyo y Descargado salen al mantener pulsado el icono, y abren su pantalla en el Surco que ya está abierto. En Safari no los hay, o no hacen esto.
- **Avisa cuando la página es vieja.** Instalado puede estar abierto días, y no tiene botón de recargar. Al volver después de una hora se compara con el servidor y, si hay otra versión, una línea bajo la cabecera ofrece recargar.
- **En iPhone se entra otra vez** después de instalarlo: no comparte la sesión con Safari.

**Con Safari hay dos cuidados.** Solo deja sonar lo que se ha tocado, y Surco usa dos reproductores que se turnan: el primer toque prepara los dos, para que la canción siguiente empiece con la pantalla apagada. Y iOS 26 deja sin sonido lo que ya estaba cargado al volver a una web instalada ([WebKit 295518](https://bugs.webkit.org/show_bug.cgi?id=295518)): la canción se carga otra vez.

**Sin hacer:** guardar música en un Safari anterior al 26, que no tiene la función que la escribe (`createWritable`). Escuchar no la necesita.

**Sin probar:** un iPhone y un Mac de verdad.

### En el coche, con Android Auto

La aplicación de Android sale entre las de música del coche. Android Auto dibuja la pantalla; Surco solo le dice qué hay y qué suena.

| Pestaña | Qué lleva |
|---|---|
| Inicio | Las vistas, lo que sale de tus escuchas, lo último escuchado y lo recién publicado |
| Favoritos | Las canciones marcadas |
| Listas | Las propias |
| Descargado | Lo que suena sin red |

- **Todo lo contesta la página**, que es quien sabe la música y la toca (`src/ssr/app/car/`). Así hay un solo reproductor, y cambiar lo que se ve en el coche no obliga a instalar nada.
- **No hace falta abrir Surco antes.** Si está cerrado, la aplicación abre la misma página sin ventana. Al abrir Surco en el móvil, la ventana sigue por donde iba.
- **Por voz:** se busca lo dicho y suena lo primero que se encuentra. Sin decir qué, sigue lo último.
- **Si no puede, dice por qué**: que hay que entrar en el móvil, que no hay red o que no hay nada que escuchar. En el coche no se puede entrar.
- **Solo lo ven el sistema y las aplicaciones que vienen con el móvil**, como Android Auto. A cualquier otra se le niega, también las portadas.
- **Cerrar Surco desde «recientes» para la música**, como hasta ahora. Se puede volver a pulsar en el coche.

**Una vez por móvil:** Android Auto esconde lo que no viene de Google Play. En sus ajustes, pulsar diez veces en «Versión» para abrir los de desarrollador, y ahí marcar «Orígenes desconocidos». Después, elegir Surco en «Personalizar aplicaciones».

### En la pantalla de inicio, con los widgets

Son dos, y cada uno enseña lo que cabe en el tamaño que se le dé. El fondo es el cristal negro del reproductor, también de día.

| Widget | De | A | Qué lleva |
|---|---|---|---|
| Reproductor | 1×1 | Todo el ancho | La carátula y un botón. Al crecer: nombre, anterior y siguiente, favorito, por dónde va, aleatorio, repetir, y hasta dos filas de discos |
| El disco | 2×2 | Toda la pantalla | Lo mismo que la pantalla de lo que suena: el surco, la aguja y la carátula en el centro |

- **Un toque en un disco lo pone a sonar.** Primero van los favoritos, después lo último escuchado y lo recién publicado. Sin red, lo descargado.
- **Preguntan a la página por la misma vía que el coche**, así que funcionan con Surco cerrado. Aleatorio, repetir y favorito se cambian sin que suene nada.
- **La aguja avanza cada 5 segundos**, y solo con la pantalla encendida. Android no deja animar un widget de forma continua.
- **Las letras y el disco llegan como imágenes**, porque un widget no puede cargar fuentes. Crecen con el tamaño de letra del móvil, hasta un 30 %, y los lectores de pantalla dicen lo mismo.
- **Lo que enseñan se guarda en el móvil** para que siga ahí al reiniciarlo: la última canción, los nombres de los discos y sus carátulas, sin cifrar y fuera de las copias de Google. Nunca el audio. Solo se escribe si hay algún widget, y se borra al quitar el último, o cuando Surco ve que ya no hay nadie dentro.

## 7. En el dispositivo, cifrado

| | Qué es | Cuánto |
|---|---|---|
| **Caché** | Lo escuchado se queda, y se borra lo más antiguo | 500 MB, se cambia en Descargado |
| **Descargado** | Lo que el oyente marca para tener sin red | Lo que quepa |

- **Cada parte se cifra aparte** con AES-GCM y se guarda en el almacén privado del navegador (OPFS). Lleva atados la canción y su número: no se puede cambiar una por otra, y se puede saltar a mitad sin descifrar lo anterior.
- **La clave se crea en el dispositivo** y no se puede exportar desde la página. Una por persona y navegador. Al servidor no llega nunca: si se pierde, se vuelve a descargar.
- **Solo se guardan canciones enteras**, un fichero por canción. Si algo está dañado, se borra y se vuelve a pedir.
- **Caduca a los 30 días sin conectar**, como en Spotify. Al volver a haber red se renueva sola.
- **Al cerrar sesión, o si ya no tiene acceso,** se borran la clave y los ficheros en cuanto el dispositivo conecta. Si alguien cierra el navegador a mitad, se termina la próxima vez.
- **Si la sesión caduca**, lo guardado queda cerrado hasta que entre la misma persona. Si entra otra, se borra.
- **Lo retirado del catálogo** se borra en la siguiente conexión.
- **Lo descargado se pone al día solo:** si un disco, una vista o una lista cambia, al conectar se traen las canciones nuevas y se quitan las que ya no están.
- **Surco abre sin red**, solo con lo que hay en el dispositivo.

### Abrir sin red

El *service worker* guarda los ficheros de las pantallas, unos 4 MB, que no llevan nada de nadie. Si el servidor no contesta en 4 segundos, o contesta que está caído, abre con ellos. La página pregunta quién es; si tampoco le contestan, entra con la última persona que Surco reconoció, y solo para escuchar.

Mientras no hay respuesta, vuelve a preguntar cada 15 segundos y al recuperar la red.

Cada versión nueva se guarda entera antes de usarse, y la anterior se queda por si hay otra pestaña con ella. Se busca al abrir Surco y al volver a él después de una hora, para que la próxima vez ya esté aquí.

### Mientras se abre

Tras una versión nueva hay que volver a traer el código y los estilos. Hasta que llegan los estilos y las letras se ve el logo, con la misma pantalla con la que abre la aplicación, y no la página a medio vestir. Va dentro de `src/index.html`, porque un fichero llegaría con los demás.

- **No espera al código:** la página ya viene escrita del servidor, y lo que se pulse antes de tiempo se atiende después.
- **Como mucho, 4 segundos.** Con una red muy lenta la página se ve igual, y los iconos llegan luego.
- **Lo de las demás pantallas se descarga al final,** para no quitarle sitio a lo que se está viendo.

### Qué protege y qué no

| Caso | Resultado |
|---|---|
| Alguien copia los ficheros de audio del almacén | No le sirven |
| Otra persona entra en Surco en el mismo navegador | No ve lo del anterior: se borra |
| Alguien mira el almacén del navegador | Ve los títulos y las carátulas de lo guardado, no el audio |
| Un oyente decidido, con las herramientas del navegador | **Puede sacar el audio**: para que suene hay que descifrarlo |
| Alguien copia el perfil entero del navegador | **Puede llevarse también la clave** |
| Un dispositivo que no vuelve a conectarse | Lo conserva, y Surco deja de abrirlo a los 30 días |

Spotify añade un DRM del sistema para eso, y necesita licencias de terceros. Aquí se escucha por invitación: basta con que no queden MP3 sueltos.

Heredado de lo medido en Vitral: Firefox da 10 GB por sitio y al llenarse **escribe de menos sin avisar**. Hay que comprobar cada escritura.

## 8. Qué cambia en los demás

### Vitral

**Hecho en la [fase 1](#resultados-de-la-fase-1)**, y publicado en la versión 1.11.0.

| Cambio | Para qué |
|---|---|
| **Aceptar cuentas de servicio** en su API, con un token de Hydra | Hoy solo entiende su propia cookie. Se comprueba la firma con las claves públicas de Hydra (el cliente los pide como JWT), sin abrirle el puerto de administración |
| **Preguntar a Keto por `ServiceAccount:<cliente>`** | Hoy solo pregunta por personas |
| **Darle un dueño** en su base de datos | Los dueños son un identificador de persona de Ory (`uuid`), y el de un cliente es un nombre. Una tabla `applications` une los dos, y así ficheros, etiquetas y cuotas funcionan sin cambios |
| **Pedir conexiones, subidas y descargas para alguien** (`app:surco:<persona>`), eligiendo el tamaño de parte al descargar y con 5 minutos de validez | Que el permiso de uno no le sirva a otro. Es lo que ya hacen los enlaces con `link:<enlace>` |
| **El paquete `@litline/vitral`**, con el cliente y las transferencias del navegador | Hoy solo existen dentro de su repositorio. Está en npm |
| **Contar más rápido** los ficheros de cada carpeta | [Tener una por autor y por disco](#cuántas-carpetas-aguanta). No cambia la API, y lo nota cualquiera con muchas carpetas |
| **Preguntar con una regla sin guardarla**, `POST /api/files/search` | [Carpeta más etiquetas](#preguntar-sin-guardar): Explorar y las listas inteligentes |
| **Distinguir aplicaciones de personas** en su administración | Que Surco no parezca alguien que ha entrado |
| **Pedir también la conexión QUIC para alguien** (sin publicar todavía) | [La aplicación de Linux](#las-aplicaciones). Hasta que Vitral lo tenga, en ella no suena nada |

- **Sin cookie no hay CSRF:** las peticiones con token no pasan por la comprobación de `Origin`. Con cookie, todo sigue igual.
- **Una cuenta de servicio no administra nada:** solo ficheros, etiquetas, carpetas, subidas, conexiones y papelera, sin vaciarla.
- **Sirve para lo que venga.** Nada de esto habla de música: una aplicación de vídeo o de libros usaría lo mismo.

### Bia

Nada de código. Dos clientes en Hydra, y Surco en `ALLOWED_ORIGINS` para repartir sus perfiles. 

**La cuenta de servicio ya está en manifiestos**, en `xuty-lab/xuty-dev` (`access/clients/surco.yaml` y `access/vitral`): el cliente `surco-vitral` y su perfil `no-links`, que una tarea mantiene en Keto, como los permisos del registro.

### Litline

**El color es el azul de Vitral.** Surco vive sobre Vitral, y lo dice. Hoy la norma es "cada aplicación usa un color, el suyo", así que se amplía:

> Una aplicación que vive sobre otra toma su color, y se distingue por su dibujo.

- Futuras aplicaciones sobre Vitral también serían azules: **el azul pasa a ser el contenido**.
- **El precio:** en una fila de pestañas, Vitral y Surco solo se distinguen por la forma. El dibujo tiene que ser muy distinto a 16 px.
- Es `provideLlTheme({ app: 'surco' })`: un nombre propio que apunta al mismo azul, por si un día cambia.

**El logo:** dos arcos concéntricos en tinta, los surcos, y un trazo encendido que los toca, la aguja. Bia tiene un arco vertical, Vitral una diagonal y Block IO una figura isométrica: el círculo está libre.

**Litline → Vitral → Surco.** La animación cuenta la dependencia: la luz sale de Litline, dibuja Vitral, y su línea encendida se suelta y dibuja los surcos. `ll-logo` ya sabe hacerlo, con `through`.

- **Solo la primera vez en cada dispositivo**, en la portada. Dura el doble que las demás, y al abrir Surco cada día cansaría. Después, de Litline a Surco.
- Con `prefers-reduced-motion`, aparece ya dibujado.
- Los oyentes ven pasar el dibujo de Vitral, sin su nombre.

**Las piezas de música también son de Litline:** las carátulas, los iconos, el orden arrastrando, las estanterías, las filas de canciones, la cola y el reproductor. La maqueta completa está en Litline, en `projects/litline/docs/surco.html`.

## 9. Pantallas

A la izquierda, un menú; en el móvil, abajo. El reproductor está siempre a la vista, encima del menú del móvil.

| Pantalla | Qué tiene |
|---|---|
| Inicio | Destacado, con [las vistas de los curadores](#las-vistas-de-los-curadores); Para ti, con lo que más pones, las olvidadas si llegan a 5 canciones, los descubrimientos y las mezclas; lo último que escuchaste y lo último publicado |
| Artistas | [Unos pocos para empezar](#los-artistas-por-partes), y todos por orden alfabético, por partes |
| Un artista | Su foto sobre el cristal oscuro, y cuántos oyentes tuvo este mes si son dos o más. Sus canciones populares; si aún las escucha poca gente, unas de cada disco. Su discografía por tipo, [los que firma con otros nombres, sus grupos](#quién-es-quién), artistas parecidos y dónde aparece |
| Álbum | Carátula, artista, fecha y canciones en orden |
| Buscar | Canciones, discos y artistas, sin acentos ni mayúsculas |
| Explorar | [Lo que Surco propone a cada uno](#recomendaciones), y puertas por género, estado de ánimo y década |
| Elegir por etiquetas | Dentro de Explorar: filtrar por artistas, género, época y lo que haya etiquetado. Un curador lo guarda como vista de Inicio, y cualquiera como lista suya que se llena sola |
| Descargado | Lo que suena sin red en este dispositivo, lo escuchado hace poco y el espacio que ocupa |
| Tuyo | [Favoritos y listas](#tuyo) |
| Sonando | Carátula, progreso y cola, sobre el cristal oscuro de Litline |
| **Catálogo** | Borradores, publicado, retirado, sueltos, con buscador, filtros y orden; [etiquetas que faltan](#etiquetas-que-faltan), vistas de Inicio y papelera. Solo con su permiso. Subir pide otro |
| Ajustes | Idioma, aspecto y [compartir entre dispositivos](#entre-dispositivos). En el menú de la cuenta |
| **Administrar** | Personas, perfiles, espacio y reparto. La actividad se apunta, y falta su pantalla. Solo para quien puede |

- `/artistas/<artista>` y `/artistas/<artista>/<álbum>` son direcciones que se pueden guardar.
- **La línea encendida es lo que suena:** el progreso de la canción. Lo descargado y lo pausado se dicen con un símbolo, no con otro color.
- **Si Vitral no responde**, solo suena lo que está en el dispositivo. Administrar dice qué pasa.

Se instala como aplicación desde Chrome y Edge, además de [las propias](#las-aplicaciones). El tema también se cambia arriba, en cualquier pantalla. El idioma, sin haber entrado, también.

### Tuyo

- **Favoritos** con el corazón: en el menú de cada canción, en la barra del reproductor y en Sonando.
- **Listas** con las canciones que se quieran, desde el menú de una canción o con un disco entero. Se ordenan arrastrando o con el teclado.
- **Listas que se llenan solas:** en "Elegir por etiquetas", dentro de Explorar, se elige y se guarda. Entra lo que se publique después y lo cumpla.
- **Solo las ve su dueño**, tampoco quien administra. Para los demás, no existen: la API contesta lo mismo que si no estuvieran.
- **Lo que se retira del catálogo** desaparece de ellas. Si vuelve, vuelve a su sitio.
- Se descargan como un disco. **Sin red se ven y suenan, pero no se cambian**, para no pisar lo que se haya cambiado en otro dispositivo.
- Hasta 500 listas por persona y 1000 canciones en cada una.

### Cómo se mueve

- **Deslizar la canción que suena**, en la barra y en Sonando, pasa a la siguiente o a la de antes. Es `ll-swipe`, de `@litline/design`. Vale arrastrar un 30 % o un lanzamiento corto. Si el sistema se queda con el gesto, no cambia nada. Hacia atrás va siempre a la canción de antes: el botón, pasados unos segundos, vuelve al principio de la misma.
- **La carátula viaja** de su sitio en la cuadrícula a la cabecera del disco, y de la barra al disco de Sonando. Solo una puede tener cada nombre (`app-cover`, `app-record`): dos iguales cancelan toda la transición.
- **Una línea fina** arriba dice que la pantalla que se ha pedido está en camino, solo si tarda más de 200 ms.
- Con movimiento reducido todo cambia sin moverse.

## 10. Código

Mismo stack y organización que Bia y Vitral: Angular con SSR y Litline, Express, Inversify, contrato OpenAPI con cliente tipado (`@litline/surco`), PostgreSQL, Transloco en español e inglés, y Vitest con el 80 % de cobertura.

- **Un solo programa.** Las transferencias son las de Vitral.
- **Un solo sitio conoce la API de Vitral**, detrás de una interfaz propia, como hace Vitral con Block IO.
- **El servidor pregunta a Vitral por la red interna**, y Vitral solo deja pasar a Surco además de a Traefik.
- En el clúster, en su propio *namespace*, `surco`, y en `surco.<dominio>`.

## 11. Fases

La **primera versión** son las fases 0 a 3: con eso ya se puede invitar a alguien.

| Fase | Resultado | Se da por buena cuando |
|---|---|---|
| 0 | Pruebas de riesgo, con código de usar y tirar. [Hecha, menos el móvil](#resultados-de-la-fase-0) | Una canción suena por WebRTC en partes pequeñas y se salta a mitad, en Chrome y Firefox. En un Android con la pantalla bloqueada suenan 10 seguidas. Una cifrada suena sin red. Vitral reconoce por su firma un token de la cuenta de servicio |
| 1 | [Cambios en Vitral](#vitral). [Hecha](#resultados-de-la-fase-1) | Un permiso pedido para una persona no sirve en la conexión de otra. La cuenta de servicio no alcanza ficheros ajenos, no administra y no vacía la papelera. Con 20.000 canciones y 2.500 carpetas, listarlas tarda menos de un segundo |
| 2 | Entrar, subir, catálogo, carátulas, etiquetas y publicar. [Hecha, sin desplegar](#resultados-de-la-fase-2) | Una carpeta con varios discos sube con un corte a mitad y queda publicada, en orden y con sus etiquetas y carpetas en Vitral. Nada sin publicar sale en la API de un oyente |
| 3 | Artistas, discos, vistas de Inicio, buscar, explorar, reproductor, cola y pantalla de bloqueo. Personas y perfiles. Despliegue. [Hecha y desplegada, sin probar fuera de casa](#resultados-de-la-fase-3) | Una persona invitada, desde otra red y con su móvil, escucha un disco entero sin tocar nada. Las colaboraciones de dos artistas salen completas, y ninguna sin publicar |
| 4 | Caché, descargas cifradas y abrir sin red. [Hecha, sin probar en el móvil](#resultados-de-la-fase-4) | En modo avión suena lo descargado. Al quitar el acceso y conectar, no queda nada |
| 5 | Favoritos, listas y listas inteligentes. [Hecha](#resultados-de-la-fase-5) | Una lista propia no cambia nada del catálogo ni la ve nadie más |

### Resultados de la fase 0

Código en `pruebas/fase-0`, con el servicio de transferencias y la conexión de Vitral, Chrome 129 y Firefox 155 en Linux. Cada canción es un tono que cambia cada 10 segundos, y se comprueba cuál se oye.

| Prueba | Chrome | Firefox |
|---|---|---|
| Suena por WebRTC y salta: MP3, FLAC, Opus, Ogg, AAC y WAV | Sí | Sí |
| Sigue sonando si el navegador cierra el *service worker* | Sí | Sí |
| Cuatro cambios de canción, renovando permisos caducados | 10-19 ms de hueco | 14-24 ms |
| Cifrada, con el servidor apagado: abre, suena y salta | Sí | Sí |
| El fichero guardado no tiene audio legible, la clave no se exporta, y una parte cambiada por otra se nota | Sí | Sí |
| **10 seguidas en Android, con la pantalla bloqueada** | [3 seguidas](#el-móvil-se-para-al-cambiar-de-canción). Falta llegar a 10 | - |

**Cuenta de servicio, con Hydra 26.2:** un cliente con `access_token_strategy: jwt` recibe un token que se comprueba solo con las claves públicas, en menos de 2 ms. Se rechazan el caducado, el retocado, el firmado por otro, el que no lleva firma y el opaco. **Un token bueno de otro cliente también tiene la firma bien**, así que Vitral debe mirar además `client_id` y la audiencia.

Sin probar todavía: una red de fuera de casa, y varios oyentes a la vez.

#### El móvil se para al cambiar de canción

Con Chrome 152 en Android y un solo `<audio>`, dos veces de dos. Las dos iguales, con la pantalla bloqueada:

| Segundo | Qué pasó |
|---|---|
| 0 | Suena una canción |
| 180 | Acaba entera, y la siguiente empieza en 0,1 s |
| 185-187 | Se pierden las cuatro conexiones, y tampoco sale nada por internet. Se para en el segundo 6,3: solo sonó lo adelantado |
| Al desbloquear | Vuelve la red, y sigue sonando |

**Lo que se sabe:** el móvil deja a Chrome sin red al cambiar de canción, y no solo a WebRTC. Cambiar con el botón «siguiente», a los 5 s de bloquear, no falló. **Lo que se supone:** en ese instante no suena nada, y Android deja de tratarlo como un reproductor.

**Lo que lo arregla:** dos canciones enteras por delante, y dos `<audio>`, para que la siguiente arranque 0,6 s antes de que acabe la actual. En el mismo móvil, con la pantalla apagada, cambió bien **tres veces de tres**, y tras cada una bajó otra canción entera en 2,3 s: la red siguió viva.

**Sin saber** 🔶: a los diez minutos la pantalla se encendió y se apagó dos veces, y ahí acaba el registro. El cuarto cambio, que tocaba minuto y medio después, no está. Puede ser que se cerrara la página, o que Android la parara. Hay que repetirla hasta las 10.

### Resultados de la fase 1

Con Hydra, Keto, PostgreSQL y Block IO reales, el servidor y las transferencias de Vitral compilados, y el paquete `@litline/vitral` instalado desde fuera. Todo en local, sin navegador: la conexión WebRTC la abrió Node.

| Prueba | Resultado |
|---|---|
| Entra con su token. No entra sin audiencia, con el token cambiado, ni otro cliente bien firmado pero sin perfil | Sí |
| No administra, no comparte y no vacía la papelera | Sí |
| Lo que se firma para Ana, de subida o de bajada, no sirve en la conexión de Luis | Sí |
| Una canción sube y vuelve idéntica en partes de 64 KiB, con permisos de 5 minutos | Sí |
| 20.000 canciones y 2.500 carpetas: listarlas | 0,1 s |
| Un autor y un género, o dos autores juntos | 30-35 ms |

**El espacio:** para Vitral, Surco es uno más, con 20 GB de cuota. Bastan para las pruebas. Antes de cargar toda la música hay que subirla en su administración, y mirar también el límite de todos.

### Resultados de la fase 2

En local, con Bia, Ory, PostgreSQL, Vitral con sus transferencias y Block IO reales, y dos Chrome: el de una curadora y el de un oyente. Cinco discos inventados: 14 ficheros, 150 MB.

| Prueba | Resultado |
|---|---|
| Se elige la carpeta y salen los cinco discos, con sus autores, pistas, discos y carátulas | Sí |
| Se para el servicio de transferencias con 43 MB subidos, y vuelve | Siguió sola hasta el final |
| Se recarga la página y se elige la misma carpeta | No sube nada otra vez |
| "Publicar todos", con uno al que le falta el artista | Publica cuatro, y abre el que falta |
| Etiquetas y carpetas en Vitral: `Catálogo / Artista / Disco`, `Borradores` y `Carátulas` | Correctas |
| Lo que recibe el oyente antes de publicar | Nada. El catálogo y las subidas le contestan 403 |
| Cambiar título, orden y carátula, retirar y volver, papelera y deshacer | El oyente lo ve al recargar |

Pruebas automáticas: 259 del servidor y 83 de la web, que pasan por el 95 % de las líneas.

### Resultados de la fase 3

En local, con los mismos servicios reales y los mismos discos. Chrome 129 y Firefox 155.

| Prueba | Resultado |
|---|---|
| Un disco entero, sin tocar nada | Tres canciones seguidas, sin cortes y con unos 5 ms entre una y otra. Sale en lo último escuchado |
| Saltar, pasar a la siguiente, pausar, recargar y seguir donde iba | Sí, en los dos navegadores |
| Se cae el servicio de transferencias y se salta a lo que aún no ha llegado | Vuelve sola unos segundos después de que vuelva el servicio, en el mismo sitio |
| Sin *service worker* | Suena, con la canción entera en memoria |
| Dos artistas juntos: sus cuatro canciones. Se retira una | Salen cuatro, y luego tres. Con el disco retirado, no queda ni el nombre de la artista |
| Un oyente pide el catálogo, las vistas del curador o los accesos | 403 |
| Dar y quitar un perfil, y crear uno nuevo, contra Bia | Sí |
| La imagen, con el disco en solo lectura | Arranca |

Pruebas automáticas: 275 del servidor y 136 de la web, por encima del 95 % de las líneas.

**Tarda en empezar la primera vez:** 2,7 s en ese ordenador, 2,5 de ellos esperando a que Chrome termine de buscar sus direcciones. Tiene muchas redes de Docker y Kubernetes, y desde ellas no contesta nadie. `@litline/vitral` espera a la lista completa; podría seguir en cuanto tenga la dirección pública. Falta medirlo en un móvil.

**Sin probar:** fuera de casa, el móvil con todo junto, y un catálogo grande.

### Resultados de la fase 4

En local, con los mismos servicios reales. Chrome 129 y Firefox 155.

| Prueba | Chrome | Firefox |
|---|---|---|
| Se descarga un disco de 17 MB y se apagan Surco y las transferencias: abre, suena, salta y pasa a la siguiente | Sí | Sí |
| El audio guardado no se puede leer | Sí | Sí |
| Vuelven los servidores | Se entera solo | Se entera solo |

Y solo en Chrome:

| Prueba | Resultado |
|---|---|
| Se quita el acceso mientras suena lo descargado | Para a los 29 s. No quedan clave, ficheros, carátulas ni cola |
| Se retira una canción del catálogo | Al abrir Surco, desaparece del dispositivo |
| Se cierra sesión | No queda nada |
| Se cierra el navegador a mitad de una descarga | Sigue sola al abrirlo. La canción que iba a medias empieza de nuevo |
| El servidor está encendido pero no contesta | Abre con lo del dispositivo en 8 s |
| Se despliega otra versión | La guarda, y conserva la anterior |

Pruebas automáticas: 279 del servidor y 161 de la web, por encima del 94 % de las líneas.

**Lo que hay que saber:**

- Las descargas avanzan con Surco abierto. Con la pantalla apagada, Android puede pararlas; siguen al volver.
- Lo que se escucha sin red no cuenta en "Lo más escuchado".

**Sin probar:** el móvil, instalada y en modo avión, y un dispositivo sin sitio de verdad.

### Resultados de la fase 5

En local, con los mismos servicios reales. Chrome 129 y Firefox 155.

| Prueba | Resultado |
|---|---|
| Marcar favoritas, crear una lista desde una canción, ordenarla y descargarla | Sí, en los dos |
| Se apaga Surco: se ven los favoritos y las listas, y lo descargado suena | Sí, en los dos |
| Guardar lo elegido en Explorar como lista que se llena sola | Sí, en Chrome |
| Otra persona, que además administra, intenta leer, renombrar, llenar, ordenar, vaciar y borrar una lista ajena | Los seis intentos dan 404, y la lista queda igual |

Pruebas automáticas: 296 del servidor y 197 de la web, por encima del 94 % de las líneas.

### Resultados de las aplicaciones

| | Linux | Windows | Android |
|---|---|---|---|
| Se compila | Sí | Sí | Sí |
| Abre, entra con el navegador y suena | Sí, deb y AppImage | Sin probar | Sin probar |

La de Linux, en Ubuntu 24.04 con una pantalla virtual, y el AppImage en uno sin nada de sonido ni de web instalado, con MP3, M4A y FLAC por QUIC. También descarga, abre sin servidor, salta y pasa a la siguiente. Hubo que resolver:

- **La música se cortaba a los 10 segundos.** WebKitGTK toma el final de una respuesta por el final de la canción. A él se le contesta entera, y a los demás por trozos de 1 MB.
- **No dejaba guardar nada.** Tiene el almacén de ficheros, pero apagado. La aplicación lo enciende.
- **El AppImage habría salido mudo.** Ahora lleva los descodificadores dentro, y por eso pesa 144 MB; el deb, 10 MB, porque usa los del sistema.
- **La cabecera desaparecía** al cambiar de pantalla con movimiento. En ella se cambia sin él.
- **Saltar muy lejos espera** a que baje lo de en medio: 3 s en local con un FLAC de 38 MB. En MP3 apenas se nota.
- **No se podía publicar un disco con portada.** WebKitGTK no sabe hacer WebP: da un PNG sin avisar, y el servidor lo rechazaba. Ahora la hace en JPEG, y el servidor admite los dos. A Safari le pasaba igual.
- **«Elegir carpeta» solo dejaba elegir ficheros.** WebKitGTK no distingue. Ahora pregunta la aplicación, y él recorre la carpeta que le den.
- **Arrastrar música a la ventana no hacía nada en Linux.** A WebKitGTK le llega como texto, sin los ficheros. Ahora la aplicación recoge lo que se suelta y avisa a la página, que pide una carpeta como con su botón: la aplicación le da lo soltado sin abrir nada.

### Resultados de Android Auto

En un Android 17 emulado, con una aplicación del sistema que hace de coche y un Surco simulado.

| Prueba | Resultado |
|---|---|
| Con Surco cerrado y el móvil dormido, se pulsa una canción | Suena en 1 a 3 s, con su portada |
| Pasa sola a la siguiente, pausa, siguiente, anterior y saltar | Sí |
| Sin servidor y con Surco cerrado | Se ve lo descargado, y suena |
| Voz: un disco, nada que exista, y seguir con lo último | Sí, y avisa si no hay nada |
| Se abre Surco mientras suena en el coche | La ventana sigue por el mismo segundo |
| Se cierra desde «recientes» y se vuelve a pulsar en el coche | Vuelve a sonar |
| Sin haber entrado | Lo dice, y al entrar en el móvil el coche se entera |
| Otra aplicación cualquiera intenta mirar | Se le niega |
| WebRTC sin ventana | Conecta |

Hubo que resolver que **Android 17 silencia lo que arranca sin ventana**: el aviso de que suena tiene que salir en cuanto se pulsa, antes de que la página abra. Si llega tarde, todo parece ir bien y no se oye nada.

**Sin probar:** un coche y el Android Auto de verdad.

### Resultados de los widgets

En el mismo Android 17 emulado, con el lanzador del Pixel, otra aplicación que los pone en cualquier tamaño y un Surco simulado.

| Prueba | Resultado |
|---|---|
| Con Surco cerrado, se pulsa un disco, play o siguiente | Suena, y Android no lo silencia |
| Con Surco cerrado, se pulsa aleatorio | Cambia, y no suena nada |
| Favorito, siguiente y pausa mientras suena | Sí, y el favorito llega al servidor |
| Sin servidor y con Surco cerrado | Suena lo descargado, y los discos son los descargados |
| La aguja | Avanza cada 5 s. Con la pantalla apagada no se dibuja nada, y al encenderla está en su sitio |
| Se toca el fondo, con Surco cerrado, detrás o sonando sin ventana | Abre lo que suena, sin cortarlo |
| Se reinicia el móvil | Sigue la última canción |
| Ya no hay nadie dentro, o se quita el último widget | Se borra lo guardado |
| Letra del móvil al 150 % | Crece, y no se corta nada |

Si Surco muere mientras suena, el botón se queda en pausa hasta el siguiente toque, que solo lo corrige: un botón de pausa nunca hace sonar nada.

**Sin probar:** un móvil de verdad y otros lanzadores, como el de Nothing.

### Resultados de compartir entre dispositivos

En local: Surco compilado, PostgreSQL y el servicio de transferencias de Vitral de verdad; Ory y la API de Vitral, simulados. Dos Chrome distintos en el mismo ordenador.

| Prueba | Resultado |
|---|---|
| Uno escucha un disco de dos canciones y 32 MB. Después, el otro | Al segundo, el servidor solo le manda 3 MB: el 90 % se lo da el primero |
| Las cifras de Administrar | Coinciden al byte con lo que mandó el servidor |
| Se apaga el interruptor | Deja de ofrecerse al momento |
| Chrome sin UDP | Entra por el relay a los 16 s, y avisa de que irá despacio |

**Sin probar:** dos casas distintas, un móvil, Firefox, y muchos oyentes a la vez.

El logo y su animación van en paralelo, en Litline. Ninguna fase los espera.

**Más adelante:** bibliotecas privadas, igualar el volumen entre canciones, y sonidos sueltos con su propia pantalla.

## 12. Por decidir

| 🔶 | Propuesta |
|---|---|
| Sitio en las transferencias | 4 por oyente, 16 por curador, y 80 compartidas con los enlaces |
| Más de 1 GB descargado en la aplicación de Linux | Esperar a que la biblioteca de la ventana deje cambiar el tope. Si alguien lo necesita antes, guardar los ficheros desde la parte nativa |
| Que los oyentes vean el dibujo de Vitral en la primera animación | Sí, sin su nombre |
