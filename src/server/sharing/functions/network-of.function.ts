import { Request } from 'express';

/** The first half of an IPv6 address is the one of the network. Each device has the other one, and it changes */
function halfOf(address: string) {
    const [start, end] = address.split('::').map((side) => side.split(':').filter((group) => group));
    const zeros = end ? Array<string>(Math.max(0, 8 - start.length - end.length)).fill('0') : [];

    return [...start, ...zeros, ...(end ?? [])]
        .slice(0, 4)
        .map((group) => group.replace(/^0+(?=.)/, '').toLowerCase())
        .join(':');
}

/**
 * From where a device goes out to the internet. Two that go out from the same place are usually in the same house, and
 * WebRTC takes the short way between them. Some companies put many houses behind one address, and anybody can invent it:
 * it is only to choose whom to ask first
 */
export function networkOf({ headers, socket }: Pick<Request, 'headers' | 'socket'>): string {
    // The one of Cloudflare, or of another proxy. Without them, whoever calls
    const said = headers['cf-connecting-ip'] ?? headers['x-forwarded-for'] ?? socket.remoteAddress ?? '';
    const address = String(said).split(',')[0].trim().replace(/^::ffff:(?=\d+\.)/i, '');

    return address.includes(':') ? halfOf(address) : address;
}
