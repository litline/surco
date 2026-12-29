import { parseArgs } from 'node:util';

import { RtcConnection } from '@litline/vitral/transfer';

import { SurcoApiClient } from '../package';

import { run } from './run.function';
import { getSay } from './say.function';
import { upload } from './upload.function';
import { work } from './work.function';

const { SURCO_URL: url, SURCO_KEY: key, LC_ALL, LANG } = process.env;
const say = getSay(LC_ALL || LANG);

const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        // There is no other way. It is written so whoever reads the order knows it
        draft: { type: 'boolean' },
        'dry-run': { type: 'boolean' },
        join: { type: 'boolean' },
    },
});
const [order, folder] = positionals;

if (!(order === 'work' || (order === 'upload' && folder)) || !url || !key) {
    console.error(say('keys.usage'));
    process.exit(2);
}

// Node has no WebRTC, and the bytes go directly to Vitral
Object.assign(globalThis, await import('node-datachannel/polyfill'));

const api = new SurcoApiClient(url, { key });
const common = {
    ...{ api, say, log: (text: string) => console.log(text) },
    connect: async () => {
        const { stunUrls } = await api.connections.settings();

        return RtcConnection.open(stunUrls, async (sdp) => (await api.connections.connect(sdp)).sdp);
    },
};

try {
    if (order === 'work') {
        const stop = new AbortController();

        ['SIGTERM', 'SIGINT'].forEach((signal) => process.once(signal, () => stop.abort()));
        await work({ ...common, run, signal: stop.signal });
        process.exit(0);
    }

    const failed = await upload({ ...common, folder, join: values.join, dry: values['dry-run'] });

    process.exit(failed ? 1 : 0);
} catch (error) {
    console.error(String((error as Error).message ?? error));
    process.exit(1);
}
