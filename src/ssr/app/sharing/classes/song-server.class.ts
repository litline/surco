import { partCount } from '@litline/vitral/transfer';

import { Bytes, ILocalSong } from '../../device/interfaces/device.interface';

import { hashesOf, hashOf, hexOf } from '../functions/hashes-of.function';
import { ISongOffer } from '../interfaces/sharing.interface';

import { HASHES } from './song-taker.class';

/** The size that every browser can take in one message */
const FRAME = 64 * 1024;
/** Bytes that wait to leave */
const MAX_BUFFERED = 1024 * 1024;
const LOW_BUFFERED = 256 * 1024;
/** Devices at once. The connection of a house does not give for more, and somebody is also using it */
const MOST = 3;
/** ms to find the addresses of this device */
const GATHERING = 2000;
/** ms without anybody asking for anything */
const SILENCE = 20_000;

export interface ISongServerOptions {
    find(song: string): Promise<ILocalSong | undefined>;
    stunUrls(): Promise<string[]>;
}

const wait = (target: EventTarget, type: string, ms: number, check: () => boolean) =>
    new Promise<void>((resolve) => {
        const finish = () => {
            clearTimeout(timer);
            target.removeEventListener(type, look);
            resolve();
        };
        const look = () => check() && finish();
        const timer = setTimeout(finish, ms);

        target.addEventListener(type, look);
        look();
    });

/** Gives other devices the songs that are here. They speak as with the transfer service of Vitral, only to ask for parts */
export class SongServer {
    private readonly peers = new Set<RTCPeerConnection>();

    constructor(private readonly options: ISongServerOptions) {}

    /** The answer to an offer, or nothing when it can not now. That connection only gives the song of the offer */
    public async accept({ song, sdp }: ISongOffer): Promise<string | undefined> {
        if (this.peers.size >= MOST) {
            return undefined;
        }

        let peer: RTCPeerConnection | undefined;

        try {
            const local = await this.options.find(song);

            if (!local) {
                return undefined;
            }

            const urls = await this.options.stunUrls();

            peer = new RTCPeerConnection({ iceServers: urls.length ? [{ urls }] : [] });
            this.follow(peer, local);
            await peer.setRemoteDescription({ type: 'offer', sdp });
            await peer.setLocalDescription();
            await wait(peer, 'icegatheringstatechange', GATHERING, () => peer!.iceGatheringState === 'complete');

            return peer.localDescription!.sdp;
        } catch {
            this.end(peer);

            return undefined;
        }
    }

    public close() {
        this.peers.forEach((peer) => this.end(peer));
    }

    private end(peer?: RTCPeerConnection) {
        if (peer) {
            this.peers.delete(peer);
            peer.close();
        }
    }

    private follow(peer: RTCPeerConnection, song: ILocalSong) {
        let timer = setTimeout(() => this.end(peer), SILENCE);
        const alive = () => {
            clearTimeout(timer);
            timer = setTimeout(() => this.end(peer), SILENCE);
        };

        this.peers.add(peer);
        peer.addEventListener('connectionstatechange', () => {
            if (['closed', 'disconnected', 'failed'].includes(peer.connectionState)) {
                clearTimeout(timer);
                this.end(peer);
            }
        });
        peer.addEventListener('datachannel', ({ channel }) => {
            let busy = false;

            channel.binaryType = 'arraybuffer';
            channel.bufferedAmountLowThreshold = LOW_BUFFERED;
            channel.addEventListener('close', () => {
                clearTimeout(timer);
                this.end(peer);
            });
            channel.addEventListener('message', async ({ data }) => {
                // Whoever asks waits for each part before the next one. Anybody else wants to give work
                if (busy || typeof data !== 'string') {
                    this.end(peer);
                    return;
                }

                busy = true;
                alive();

                try {
                    await this.give(channel, data, song);
                } catch {
                    // It left in the middle, or it does not speak like us
                    this.end(peer);
                } finally {
                    busy = false;
                }
            });
        });
    }

    private async give(channel: RTCDataChannel, data: string, song: ILocalSong) {
        const { type, id, part } = JSON.parse(data) as { type: string; id: number; part: number };
        const total = partCount(song.size, song.partSize);

        if (type !== 'get' || !Number.isInteger(part) || part < HASHES || part >= total) {
            channel.send(JSON.stringify({ type: 'error', id, code: 'BAD_REQUEST' }));
            return;
        }

        const bytes: Bytes = part === HASHES ? await hashesOf(total, song.part) : await song.part(part);

        for (let from = 0; from < bytes.length; from += FRAME) {
            if (channel.bufferedAmount > MAX_BUFFERED) {
                await wait(channel, 'bufferedamountlow', SILENCE, () => channel.bufferedAmount <= LOW_BUFFERED);
            }

            channel.send(bytes.subarray(from, from + FRAME));
        }

        channel.send(JSON.stringify({ type: 'sent', id, sha256: hexOf(await hashOf(bytes)) }));
    }
}
