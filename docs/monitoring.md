# Logs and metrics

[← Surco](../README.md) · [Development](development.md) · [Design](diseno.md) · [Deploy](despliegue.md) · **Logs and metrics**

What Surco says of itself, who changed the catalogue, and what to adjust with it.

**None of it says who listens to what.** The numbers have no person and no song, and lists, favourites and what is listened to are never written in the logs. With very few people, the hour of a number can still give a hint: keep Grafana for who runs the server. A proxy with a log of its own is another matter: it does see the addresses that are asked for.

## Logs

One line of JSON per event in stdout, with the same fields as Bia. VictoriaLogs (vlagent), Loki (Alloy, Promtail) and Fluent Bit read it without configuration.

| Field                | What it is                                                                       |
| -------------------- | -------------------------------------------------------------------------------- |
| `time`               | ISO 8601, in UTC                                                                 |
| `level`              | `info`, `warn` or `error`                                                        |
| `msg`                | What happened                                                                    |
| `log_type`           | `audit`: somebody did something. `app`: Surco itself                             |
| `service`, `version` | `surco` and its release                                                          |
| `request_id`         | The same in every line of a request. It is the `X-Request-Id` of the proxy, or a new one |
| `error_*`            | Name, message, cause and stack of an error                                       |

`LOG_LEVEL` is the least important level that is written, and `LOG_FORMAT=text` is easier to read in a terminal. The audit is always written.

### Audit

Every change to the catalogue, once it is known how it ended, and each time somebody enters:

| Field                  | What it is                                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------------------- |
| `action`               | What was done: `catalog.albums.update`, `catalog.albums.state.set`, `uploads.complete`, `session.create`… It comes from the address, so a new route has its own |
| `outcome`              | `success`, `denied` (no session or no permission) or `failure`. `status` is the HTTP code      |
| `actor_id`             | Who: the id of the account. It is missing when there was no session                            |
| `target_id`            | To what                                                                                        |
| `changed`, `state`     | Names of the fields that were sent, without their values, and the new state of a record        |

`actor_id` is the same in Bia, so what a person did can be followed in both. Who gives permissions is in the logs of Bia, because it is done there.

The table `activity` of the database is another thing: it is what the catalogue shows to the curators, and it lasts forever. The logs last what your storage keeps.

### Queries

In LogsQL, for VictoriaLogs:

```
# Who published, withdrew or deleted a record
{kubernetes.pod_namespace="surco"} action:="catalog.albums.state.set" | fields _time, actor_id, target_id, state, outcome

# Everything one person did, in Surco and in Bia
log_type:=audit actor_id:="<id>" | fields _time, service, action, outcome

# Who tries what they can not
{kubernetes.pod_namespace="surco"} log_type:=audit outcome:=denied | stats by (actor_id, action) count() times

# Everything that happened in one request
request_id:="<id>"
```

In LogQL, for Loki: `{namespace="surco"} | json | log_type="audit" | outcome="denied"`

## Metrics

With `METRICS_PORT`, Surco opens that port with `/metrics`, for Prometheus or VictoriaMetrics. Anybody who reaches it can read it, so do not publish it.

| Metric                                         | What it is                                                                   |
| ---------------------------------------------- | ---------------------------------------------------------------------------- |
| `surco_plays_total{from,new}`                  | Songs listened to, by where they were chosen. `new="yes"`: the first time for that person |
| `surco_skips_total{from}`                      | Songs left for another one before counting                                   |
| `surco_listeners{days}`                        | People that listened to something in 1, 7 and 30 days                        |
| `surco_songs`, `surco_songs_unlabelled{lacks}` | Songs that can be listened to, and the ones without genre or year            |
| `surco_records{state}`, `surco_records_pending` | Records, and the ones that wait to be written in Vitral                     |
| `surco_taste_ties{kind}`                       | Pairs of artists that go together, by who says it: `person`, `group`, `people` or `outside` |
| `surco_taste_duration_seconds{work}`           | What recommending takes                                                      |
| `surco_outside_requests_total{service,result}`, `surco_outside_request_duration_seconds{service}` | Questions to MusicBrainz, Wikidata and ListenBrainz, each try apart |
| `surco_outside_artists{state}`                 | Artists that are known outside, that nobody knows, and that wait their turn  |
| `surco_label_suggestions_total{result}`        | Labels asked by the curators                                                 |
| `surco_sent_bytes{by}`, `surco_devices`        | Music sent by the server, the relay and other devices, and how many share now |
| `surco_task_duration_seconds{task}`, `surco_task_failures_total{task}` | What each background task takes, and its failures    |
| `surco_http_request_duration_seconds{method,route,status}` | What each route takes, with `:id` and never the real one         |
| `process_*`, `nodejs_*`                        | Memory, processor and waits of Node                                          |

`from` is `album`, `artist`, `view`, `list`, `search`, `explore` (by labels), `repeat`, `forgotten`, `discover`, `mix`, `similar` ("More like this") or `other`. The apps of before do not say it: they are `other`, and what they leave is not counted. What Surco counts by itself starts at zero when it is restarted, and `increase()` already knows it.

## What to adjust with it

| If you see                                               | Try                                                                                         |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `discover` or `mix` are left much more than `album`      | What is proposed is too far from what people like. Look first at how many songs lack genre  |
| `discover` is hardly left, but almost nothing is new     | It plays safe: there is room for more surprise                                              |
| Many ties of `outside` and few of `people`               | It is normal at the beginning. When there are more of `people`, what comes from outside can weigh less |
| Over 20 % of songs without genre                         | Review labels before touching anything else: it is what helps most                           |
| Many `busy` from a service                               | Ask it less often: `SourcesService` has the wait of each one                                |
| `person` takes over a second                             | Nothing else is answered meanwhile. It is time for another process, or another method       |
| `devices` give little music                              | Few people share, or they can not reach each other: the administration has the detail       |

These numbers compare places, and say when something gets worse after a change. To choose between two ways of recommending, repeat the measure of the [design](diseno.md#resultados) with what has really been listened to.
