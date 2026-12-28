# Development

[← Surco](../README.md) · **Development** · [Design (Spanish)](diseno.md) · [Deploy (Spanish)](despliegue.md)

To start it locally, see [Quick start](../README.md#quick-start).

## Scripts

| Script                                | What it does                                                                 |
| ------------------------------------- | ---------------------------------------------------------------------------- |
| `start`                               | Dev server with `.env`                                                       |
| `dev:up` / `dev:setup`                | PostgreSQL, and the two OAuth2 clients with the profile of Surco in Vitral   |
| `grant-access -- <account> [profile]` | Creates the profiles in Keto and gives one: `admin`, `curator` or `listener` |
| `build`                               | Contract, `dist/surco` (browser and server) and the package                  |
| `build:package`                       | `dist/package`: what other applications install as `@litline/surco`          |
| `start:prod`                          | Runs the build                                                               |
| `test`                                | `test:server` (server, client and music, node) and `test:web` (Angular)      |
| `test:coverage`                       | Both with coverage, 80% thresholds                                           |
| `typecheck`                           | `tsc --noEmit`, including specs and mocks                                    |

## Layout

| Folder         | What it has                                                                                            |
| -------------- | ------------------------------------------------------------------------------------------------------ |
| `src/openapi/` | Contract of the API. The types are generated from it                                                   |
| `src/package/` | Client of the API, the only place that knows it (`@package`). It is `@litline/surco`                    |
| `src/music/`   | What a song says about itself, and how songs become records. The browser and the server use it         |
| `src/server/`  | Express + Inversify, one folder per module. `vitral/` is the only one that knows the API of Vitral     |
| `src/ssr/`     | Angular with [Litline](https://github.com/litline/design), one folder per screen                       |
| `mocks/`       | Fixtures of the specs (`@mocks/*`), with a Vitral in memory                                            |
| `pruebas/`     | Phase 0: what was tried before starting. Nothing uses it                                               |

**What the device keeps** is in `src/ssr/app/device/`. `DeviceStore` is the only one that writes the encrypted songs, and
`public/sw.js` only keeps the files of the screens. With `npm start` there is nothing to keep: to see Surco open without
its server, use `npm run build` and `npm run start:prod`.

**What changes in Vitral waits its turn.** A change is written in PostgreSQL first (`dirty`), and `SyncService` repeats
the calls to Vitral until both are equal. So a change is never lost because Vitral is down: the record says that it is
waiting.

## Release

Pushing to `main` in Forgejo runs the tests, and releases a version and its image from the commits
([Conventional Commits](https://www.conventionalcommits.org)).

The tag reaches GitHub through the mirror, and `.github/workflows/main.yml` publishes that version there: the package
`@litline/surco` in npm, and the image in Docker Hub (`xutyxd/surco`).
