# Development

[← Surco](../README.md) · **Development** · [Design (Spanish)](diseno.md) · [Deploy (Spanish)](despliegue.md)

To start it locally, see [Quick start](../README.md#quick-start).

## Scripts

| Script                                | What it does                                                                 |
| ------------------------------------- | ---------------------------------------------------------------------------- |
| `start`                               | Dev server with `.env`                                                       |
| `dev:up` / `dev:setup`                | PostgreSQL, and the two OAuth2 clients with the profile of Surco in Vitral   |
| `grant-access -- <account> [profile]` | Creates the profiles in Keto and gives one: `admin`, `uploader`, `curator` or `listener` |
| `build`                               | Contract, `dist/surco` (browser and server) and the package                  |
| `build:package`                       | `dist/package`: what other applications install as `@litline/surco`          |
| `start:prod`                          | Runs the build                                                               |
| `build:app`                           | Installers of the app in `dist/app`. Needs Docker                            |
| `surco -- upload <folder>`             | Uploads a folder without a screen. [How](#upload-from-a-terminal)            |
| `surco -- work`                       | Brings the links of YouTube that wait. [How](#bring-from-youtube)            |
| `build:work`                          | The image that does it, `surco-work`. Needs Docker                           |
| `build:icons`                         | `src/fonts/icons.*`: the font of the icons, only with the ones in use        |
| `build:relay`                         | `public/relay.wasm` and its code, from `native/relay`. Needs Docker          |
| `test`                                | `test:server` (server, client, music and terminal, node) and `test:web` (Angular)      |
| `test:coverage`                       | Both with coverage, 80% thresholds                                           |
| `typecheck`                           | `tsc --noEmit`, including specs and mocks                                    |

## Layout

| Folder         | What it has                                                                                            |
| -------------- | ------------------------------------------------------------------------------------------------------ |
| `src/openapi/` | Contract of the API. The types are generated from it                                                   |
| `src/package/` | Client of the API, the only place that knows it (`@package`). It is `@litline/surco`                    |
| `src/music/`   | What a song says about itself, and how songs become records. The browser and the server use it         |
| `src/cli/`     | The order that uploads from a terminal, over `src/music/` and `src/package/`                            |
| `src/server/`  | Express + Inversify, one folder per module. `vitral/` is the only one that knows the API of Vitral     |
| `src/ssr/`     | Angular with [Litline](https://github.com/litline/design), one folder per screen                       |
| `native/`      | Rust: the `app`, its `link` through QUIC, its `relay` for the browsers, and what is only of `android`   |
| `mocks/`       | Fixtures of the specs (`@mocks/*`), with a Vitral in memory                                            |
| `pruebas/`     | Phase 0: what was tried before starting. Nothing uses it                                               |

**What the device keeps** is in `src/ssr/app/device/`. `DeviceStore` is the only one that writes the encrypted songs, and
`public/sw.js` only keeps the files of the screens. With `npm start` there is nothing to keep: to see Surco open without
its server, use `npm run build` and `npm run start:prod`.

**What is seen first** is in `src/index.html`: a cover with the logo until there are styles and fonts, which is the same
screen as `native/app/ui`. If one changes, the other too. The code of the other screens (`CalmPreloading`) and what the
worker keeps wait for `onceLoaded`.

**Installed from the browser**, Surco is what `public/surco.webmanifest` says, and `surco-en.webmanifest` in English:
what changes in one, changes in the other. `WebApp` knows how each browser installs it. The pictures that Chrome shows
before installing are `public/install-*`, taken from the screens with invented music. `FIRST_ANDROID`, in
`installers.store.ts`, is the `minSdk` of the app: if one changes, the other too.

**The icons** come from a font with only the ones that the screens and `@litline/design` use: whole, it is 1.5 MB. With a
new one, a test asks to run `npm run build:icons`, which needs internet, and to commit `src/fonts`. A name that is put
together from pieces is not found: write it whole.

**What is proposed to each person** is in `src/server/taste/`. Its functions are pure: `buildMap` puts together what is
known of the songs, and `suggest` chooses for somebody, always the same with the same seed. `TasteService` asks the
database and remembers. How it decides, and why, is in the [design](diseno.md#recomendaciones).

**What is asked outside** is in `src/server/outside/`, and `SourcesService` is the only one that knows those APIs. It
needs `METADATA_CONTACT`: without it nothing is asked. Each one gets a question every two seconds, at most, and the specs ask nobody.

**What is measured** is in `src/server/crosscutting/metrics/`: a new number goes in `metrics.const.ts`, and never says who.
`StateService` counts what is in the database, and `Audit` writes who changed the catalogue. Everything they have is in
[Logs and metrics](monitoring.md).

**Devices give each other songs** (`src/ssr/app/sharing/` and `src/server/sharing/`). `SongLoader` decides what each part
comes from: another device, the transfer service or, when WebRTC does not open, the relay (`src/ssr/app/relay/`). What is
in `relay/wasm/` and `public/relay.wasm` is built from `native/relay`: when it changes, run `npm run build:relay` and
commit both.

**What changes in Vitral waits its turn.** A change is written in PostgreSQL first (`dirty`), and `SyncService` repeats
the calls to Vitral until both are equal. So a change is never lost because Vitral is down: the record says that it is
waiting.

**An artist is its id.** Two of them can have the same `name`; `detail` is what tells them apart for people, and
`called` in PostgreSQL is both together, which is unique. In a request an artist is an `ArtistRef`: a text, `{ id }` or
`{ name, detail }` for a new one. A text that can be several takes the likely one (`ArtistFinder`) and leaves it in
`albums.unsure`, which does not let the record be published. In the web and in the terminal, only `People`
(`src/music/people.class.ts`) says who a written name is.

## Upload from a terminal

Make a key in "Subir música" → "Subir desde un terminal". Then, from this folder:

```sh
export SURCO_URL=https://surco.example.com
read -rs SURCO_KEY && export SURCO_KEY
npm run surco -- upload ~/Music/Triana --draft
```

| Option      | What it does                                                    |
| ----------- | --------------------------------------------------------------- |
| `--draft`   | Everything is a draft. It is always like this, also without it  |
| `--join`    | Joins the pieces that seem to be only one record                |
| `--dry-run` | Only says what it would do                                      |

It ends with `1` when something could not be uploaded: run it again and it goes on. Node has no WebRTC, so it uses
`node-datachannel`, as Vitral does: this machine has to reach the transfer service directly.

**A key only opens the routes of `key-routes.const.ts`.** A new route is closed for keys until it is written there.

## Bring from YouTube

In "Subir música" → "Traer de YouTube" the links wait in a line (`imports`). Surco does not download anything: `surco work`
takes them one by one, with a key as the ones of above, and leaves drafts. It needs `yt-dlp` and `ffmpeg`, so the easy way
is its image:

```sh
npm run build:work
docker run -d --restart unless-stopped --name surco-work -e SURCO_URL -e SURCO_KEY surco-work
```

- **What a link is** is in `src/music/read-link.function.ts`, and what comes out of a video in `read-video.function.ts` and
  `read-tracklist.function.ts`. They are pure: a description that is not understood is a new case in `youtube.spec.ts`.
- **Only `YouTube` knows `yt-dlp`** (`src/cli/youtube.class.ts`), and only `write-record.function.ts` knows `ffmpeg`.
- **When everything fails at once**, `yt-dlp` is old: `docker build --no-cache -f Dockerfile.work -t surco-work .`
- The key lasts 90 days, as any other. Without it, the program ends and says why.
- `SURCO_URL` has to be `PUBLIC_URL`, or be in `ALLOWED_ORIGINS`: with any other address, Surco answers 403.
- **It is slow on purpose**: about 15 seconds for each video of a list.
- `scripts/push-work.sh` publishes it with each version, only for the cluster ([deploy](despliegue.md#traer-de-youtube)).

## The app

A window of [Tauri](https://tauri.app) with the web of the server. What the web does different in it is in
`src/ssr/app/native/`.

```bash
SURCO_URL=http://localhost:4500 npm run build:app   # for this machine
npm run build:app                                   # for surco.litline.dev
npm run build:app -- android                        # only one of them: linux, windows or android
```

- **Linux** has no WebRTC, so its songs arrive through QUIC: Vitral has to be running its other transfer service,
  `npm run start:quic` in its repository. Private files are switched off there, and `webkit.rs` switches them on.
- **Android** is a plugin of Tauri in Kotlin, `native/android`: lock screen, notice of what plays, and downloads without
  the screen. The project in `native/app/gen` is generated each time: do not change it by hand. The APK needs a key:
  `sh scripts/android-key.sh` creates it, only once. **Without that key, who has the app can not update it.**
- **Android Auto** asks `PlayerService`, and `Pages` passes it to the page: the one of the window or, with the app closed,
  another one without a window. `src/ssr/app/car/` answers. Both sides talk in JSON through `surcoCar`, and an app that is
  already installed has to go on understanding the new web. To try it without a car there is the
  [Desktop Head Unit](https://developer.android.com/training/cars/testing/dhu) of Google.
- **The widgets** ask through the same line: `Widgets` is what they do, `WidgetPainter` what fits in each size, `Drawings`
  the images, and `Memory` what stays when Surco is closed. The groove, the covers without image and the icons are the ones
  of `@litline/design`, written again in Kotlin or in `res`: if they change there, they have to change here.
  `res/font` is its Saira in TTF, only with the weights and widths of the widgets.

## Release

Pushing to `main` in Forgejo runs the tests, and releases a version and its image from the commits
([Conventional Commits](https://www.conventionalcommits.org)).

When `native/` changed, the job `app` builds the installers with the same script as here and publishes them in the
releases of GitHub. Surco asks GitHub which ones there are and links them, if `INSTALLERS_REPOSITORY` says where.

The tag reaches GitHub through the mirror, and `.github/workflows/main.yml` publishes that version there: the package
`@litline/surco` in npm, and the image in Docker Hub (`xutyxd/surco`).
