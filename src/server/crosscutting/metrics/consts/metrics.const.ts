/**
 * Everything that is measured. None of them says who: with few people, that would be telling what each one does. Each
 * value of a label is kept apart for months, so none of them can be free text
 */
export const COUNTERS = {
    failures: {
        ...{ name: 'surco_task_failures_total', help: 'Background tasks that failed' },
        labelNames: ['task'],
    },
    outside: {
        name: 'surco_outside_requests_total',
        help: 'Questions to MusicBrainz, Wikidata and ListenBrainz, each try apart. busy: it asked to come back later',
        labelNames: ['service', 'result'],
    },
    plays: {
        name: 'surco_plays_total',
        help: 'Songs listened to. from: where they were chosen. new: the first time for that person',
        labelNames: ['from', 'new'],
    },
    skips: {
        name: 'surco_skips_total',
        help: 'Songs left before counting as listened to',
        labelNames: ['from'],
    },
    suggestions: {
        name: 'surco_label_suggestions_total',
        help: 'Records that somebody asked the labels of. unknown: nobody knows them',
        labelNames: ['result'],
    },
} as const;

export const TIMES = {
    http: {
        name: 'surco_http_request_duration_seconds',
        help: 'What answering takes. route: as it is written in the code',
        labelNames: ['method', 'route', 'status'],
        buckets: [0.025, 0.1, 0.5, 2, 10],
    },
    outside: {
        name: 'surco_outside_request_duration_seconds',
        help: 'What each try takes to be answered',
        labelNames: ['service'],
        buckets: [0.25, 1, 3, 15],
    },
    taste: {
        name: 'surco_taste_duration_seconds',
        help: 'Recommendations. map: what goes with what. person: what is proposed to one. similar: songs like one',
        labelNames: ['work'],
        buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 5],
    },
    tasks: {
        name: 'surco_task_duration_seconds',
        help: 'What each background task takes',
        labelNames: ['task'],
        buckets: [0.1, 1, 10, 60, 600],
    },
} as const;

export const GAUGES = {
    artists: {
        name: 'surco_outside_artists',
        help: 'Artists that can be listened to. waiting: they have not been asked yet. unknown: nobody knows them',
        labelNames: ['state'],
    },
    devices: { name: 'surco_devices', help: 'Devices that can give songs to others now', labelNames: [] },
    listeners: { name: 'surco_listeners', help: 'People that listened to something', labelNames: ['days'] },
    pending: { name: 'surco_records_pending', help: 'Records with changes to write in Vitral', labelNames: [] },
    records: { name: 'surco_records', help: 'Records of the catalogue', labelNames: ['state'] },
    sent: {
        name: 'surco_sent_bytes',
        help: 'Music that has arrived to the devices since ever. by: who gave it',
        labelNames: ['by'],
    },
    songs: { name: 'surco_songs', help: 'Songs that can be listened to', labelNames: [] },
    ties: {
        name: 'surco_taste_ties',
        help: 'Pairs of artists that go together, by who says it',
        labelNames: ['kind'],
    },
    unlabelled: {
        name: 'surco_songs_unlabelled',
        help: 'Songs that can be listened to and lack something',
        labelNames: ['lacks'],
    },
} as const;
