import { Sharing, SharingReport } from '../../../package';

/** Somebody wants a song that this device has */
export interface IOffer {
    id: string;
    song: string;
    sdp: string;
}

/** The devices that are open now, and what each one has. Only in memory: it is of no use when they leave */
export interface IDeviceService {
    /** Returns what to do when it leaves. The identifier is of the page, and nobody else is told */
    open(id: string, user: string, offer: (offer: IOffer) => void): () => void;
    /** What it has now */
    setSongs(id: string, user: string, songs: string[]): void;
    /** How many devices have it */
    count(song: string): number;
    /** Looks for one that has it, and returns its answer to an offer of WebRTC */
    connect(song: string, sdp: string): Promise<string>;
    /** Without `sdp`, it can not now */
    answer(offer: string, user: string, sdp?: string): void;
    now(): Sharing['now'];
}

export interface ISharingService {
    /** What a song has to be, once it is known */
    print(song: string): Promise<string | undefined>;
    /** This person has brought all of it from the server */
    savePrint(user: string, song: string, print: string): Promise<void>;
    /** Fails when listeners can not hear it */
    check(song: string): Promise<void>;
    report(report: SharingReport): Promise<void>;
    /** Of the last 30 days */
    stats(): Promise<Sharing>;
}
