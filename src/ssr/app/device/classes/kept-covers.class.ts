import { coverUrl } from '@common/functions/cover-url.function';

/** `sw.js` looks here when there is no network */
const CACHE = 'surco-covers';

/** The covers of what is kept, to see them without network */
export class KeptCovers {
    /** Only these ones: brings what is missing, and forgets the others */
    public async keepOnly(ids: string[]) {
        const wanted = new Set(ids.flatMap((id) => [coverUrl(id, 'small')!, coverUrl(id, 'large')!]));
        const cache = await caches.open(CACHE);
        const kept = new Set((await cache.keys()).map(({ url }) => new URL(url).pathname));

        await Promise.all([...kept].filter((path) => !wanted.has(path)).map((path) => cache.delete(path)));

        // One by one: it is not urgent
        for (const path of wanted) {
            if (!kept.has(path)) {
                await cache.add(path).catch(() => {});
            }
        }
    }

    public async clear() {
        await caches.delete(CACHE);
    }
}
