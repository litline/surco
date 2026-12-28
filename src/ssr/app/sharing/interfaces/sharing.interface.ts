import { Bytes } from '../../device/interfaces/device.interface';

/** Another device that is giving a song */
export interface ISongGiver {
    /** Already looked at: it is what it has to be */
    get(part: number): Promise<Bytes>;
    close(): void;
}

/** Somebody wants a song that is here. The event `offer` of Surco */
export interface ISongOffer {
    id: string;
    song: string;
    sdp: string;
    /** It seems to be in the same network */
    near: boolean;
}
