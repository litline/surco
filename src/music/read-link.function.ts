export interface ILink {
    /** `list`: each video is a song. `video`: one song, or a whole record with its marks of time */
    kind: 'list' | 'video';
    /** Always written the same way: two ways to share it are the same link */
    url: string;
}

const HOST = /^(?:(?:www|m|music)\.)?youtube\.com$/;
const VIDEO = /^[\w-]{11}$/;
/** What somebody has put together, and the records of YouTube Music. `RD…` are mixes that never end, except `RDCLAK…` */
const LIST = /^(?:PL|OLAK5uy_|RDCLAK5uy_|UU|FL)[\w-]{8,}$/;
/** `youtube.com/shorts/…` */
const PLACES = /^\/(?:shorts|live|embed|v)\/([^/]+)/;

/** What a link of YouTube is, only by how it is written. Nothing when it is something else */
export function readLink(text: string): ILink | undefined {
    let url: URL;

    try {
        url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    } catch {
        return undefined;
    }

    const short = url.hostname === 'youtu.be';

    if (!short && !HOST.test(url.hostname)) {
        return undefined;
    }

    const list = url.searchParams.get('list') ?? '';
    const video = short ? url.pathname.slice(1) : (PLACES.exec(url.pathname)?.[1] ?? url.searchParams.get('v') ?? '');

    // A video that is shared from inside of a list is the list
    if (LIST.test(list)) {
        return { kind: 'list', url: `https://www.youtube.com/playlist?list=${list}` };
    }

    return VIDEO.test(video) ? { kind: 'video', url: `https://www.youtube.com/watch?v=${video}` } : undefined;
}

/** All the ones of a text, each one once, and what is not a link of YouTube */
export function readLinks(text: string): { links: ILink[]; wrong: string[] } {
    const words = text.split(/[\s,;]+/).filter(Boolean);
    const links = new Map<string, ILink>();
    const wrong: string[] = [];

    for (const word of words) {
        const link = readLink(word);

        if (link) {
            links.set(link.url, link);
        } else {
            wrong.push(word);
        }
    }

    return { links: [...links.values()], wrong };
}
