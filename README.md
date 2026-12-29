# Surco

<p align="center">
  <img alt="Surco: two grooves and the needle that lights them" src="assets/logo-mark.svg" width="96">
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-12a066?style=flat-square&labelColor=161717"></a>
  <img alt="Transfers through WebRTC" src="https://img.shields.io/badge/transfers-WebRTC-1787c4?style=flat-square&labelColor=161717">
</p>

<p align="center">
  <a href="#quick-start"><b>Quick start</b></a> ·
  <a href="#how-it-fits"><b>How it fits</b></a> ·
  <a href="docs/development.md"><b>Development</b></a> ·
  <a href="docs/diseno.md"><b>Design</b></a>
</p>

**Surco** is music by invitation: your own records, on your own server, for the people you choose. Who keeps the
catalogue uploads a folder, corrects what the songs say about themselves and publishes it. Angular SSR on top of Express,
dressed with [Litline](https://github.com/litline/design).

> A *surco* is the groove of a record: the needle follows it, and it sounds.

## Features

- **A folder becomes records.** The browser reads each song, puts the records together, and says what is odd: a track
  that is missing, two with the same number, no cover.
- **It uploads while you review.** Straight to the server through WebRTC, and it goes on where it was when the network,
  the server or the page fail.
- **Nothing twice.** Choosing the same folder again only uploads what is missing.
- **It does not stop between songs.** They arrive in small parts, the next ones are ready before they are needed, and a
  cut of the network only delays what had not arrived. With lock screen, queue, shuffle and repeat.
- **It plays without network.** Records, views or single songs are kept on the device, encrypted, and Surco opens without
  its server. They go away when who listens logs out or loses the invitation.
- **Listeners help each other.** Whoever already has a song gives it to the next one, checked and without the server
  sending it again. On by default, with a switch, and a panel that says how much it saves.
- **Favourites and lists of your own.** With the songs you choose, or with a filter, and then they fill by themselves.
  Nobody else sees them.
- **An app for Linux, Windows and Android.** The same web in a window of its own. In a phone it goes on playing and
  downloading with the screen off, it is in the car with Android Auto, and it has widgets for the home screen.
- **It proposes music.** Lists that change every day, records and artists that you do not know, by what you listen to. It
  is worked out in your server, and says why.
- **It helps to label.** Whoever keeps the catalogue can ask MusicBrainz and Wikidata for the genre and the year of a
  record, and decides what is written. Only if you turn it on.
- **Home fills by itself.** A view is a filter with a name and an image: what is published and meets it, appears.
- **What is not published does not exist** for who listens: not even its title is in the API.
- **Everything can be undone.** A record or a song can be withdrawn and shown again, and what is deleted waits 30 days in
  the trash.
- **Who enters, from here.** People and profiles, without leaving Surco.
- **Your accounts.** Login and permissions are the ones of [Ory](https://www.ory.com), through
  [Bia](https://github.com/litline/bia).
- **Light, dark, Spanish and English.** Chosen on the server, so the HTML already comes right.

## Quick start

Needs Node 24, Docker, and the repositories of [Bia](https://github.com/litline/bia),
[Block IO](https://github.com/litline/block-io) and [Vitral](https://github.com/litline/vitral).

1. Start Bia and Vitral, with its transfer service, as the
   [quick start of Vitral](https://github.com/litline/vitral#quick-start) says. In Bia, add `http://localhost:4500` to
   `ALLOWED_ORIGINS`.
2. Here:

```bash
cp .env.example .env
npm install
npm run dev:up                            # PostgreSQL
npm run dev:setup                         # the two OAuth2 clients of Surco, and its profile in Vitral
npm run grant-access -- you@example.com   # creates the profiles, and that account administrates
npm start                                 # http://localhost:4500
```

Someone who only listens: `npm run grant-access -- friend@example.com listener`.

The installers of the app, in `dist/app`, with Docker and for the server you say:

```bash
SURCO_URL=https://music.example.com npm run build:app
```

## How it fits

```mermaid
flowchart LR
    browser([Browser]) -- pages and API --> surco[Surco]
    browser == songs, WebRTC or QUIC ==> transfer[Transfer service of Vitral]
    browser == songs they already have ==> other([Other browsers])
    surco -- records, covers, sessions --> postgres[(PostgreSQL)]
    surco -- service account --> vitral[Vitral]
    surco -- login --> bia[Bia and Ory]
    transfer --> blockio[Block IO]
    transfer -- signed permits --> vitral

    classDef light fill:#0c100f,stroke:#46bdf5,stroke-width:2px,color:#dbe3de
    classDef service fill:#0c100f,stroke:#6a6e6c,color:#dbe3de
    classDef outside fill:none,stroke:#85847c
    class surco light
    class vitral,transfer,blockio,postgres,bia service
    class browser,other outside
```

[Vitral](https://github.com/litline/vitral) keeps the files, with their tags and folders, and moves the bytes. It is a
piece of the installation, like PostgreSQL: Surco enters with an account of its own, and nobody who uses Surco needs to
know that it is there. The songs never go through Surco or its tunnel.

## Documentation

| | What it has |
| --- | --- |
| [Development](docs/development.md) | Scripts, folders and releases |
| [Design](docs/diseno.md) | How everything works, with what was measured to decide it. In Spanish |
| [Logs and metrics](docs/monitoring.md) | What Surco says of itself, who changed the catalogue, and what to adjust with it |
| [Deploy](docs/despliegue.md) | Step by step, in a Kubernetes cluster with Flux. In Spanish |

## License

[MIT](LICENSE): use it, change it and ship it, also in closed products, keeping its notice. The music is of who made it:
only upload what you can share.

What Surco distributes keeps its own license:

- **Dependencies**: `3rdpartylicenses.txt`, which every build leaves in `dist/surco` and goes inside the image.
- **Fonts**: Saira and JetBrains Mono (SIL Open Font License 1.1) and Material Symbols (Apache 2.0), in
  [`third-party-fonts.txt`](public/third-party-fonts.txt), also served by Surco at `/third-party-fonts.txt`.

Ory is a name of its owner, used here only to say what Surco works with.

---

<p align="center">
  <sub>Surco is part of <a href="https://litline.dev/en/">Litline</a>. Built with <a href="https://github.com/litline/design">its components</a>, over <a href="https://github.com/litline/vitral">Vitral</a>.</sub>
</p>
