import { keyOf } from './key-of.function';

/** Folders that do not say anything about what is inside */
const NOBODY = /^(audio|descargas|discos|downloads|escritorio|desktop|flac|m[uú]sica|mp3|music|my music)$/i;
const DISC = /^(?:cd|dis[ck]|disco)[\s_.-]*(\d{1,2})\b/i;
const DISC_BEHIND = /\s*[-–,]?\s*[([]?\b(?:cd|dis[ck]|disco)[\s_.-]*(\d{1,2})[)\]]?\s*$/i;
const NUMBERS = /^(?:(\d{1,2})[-.])?(\d{1,3})(?:\s*[-–._)]\s*|\s+)(?=\S)/;
const UNCLEAR = /^[1-9]\d*\s+$/;

export interface INames {
    title: string;
    /** With its number, when that may be a part of the title: `4 minutos` */
    whole?: string;
    disc?: number;
    track?: number;
    /** What is around it: the folder of the record, without the one of each disc */
    folder: string;
    album?: string;
    artist?: string;
    released?: string;
}

/** `El disco (CD 2)` is the second disc of `El disco` */
export function splitDisc(album: string): { album: string; disc?: number } {
    const [found, disc] = DISC_BEHIND.exec(album) ?? [];

    return found && found !== album
        ? { album: album.slice(0, -found.length).trim(), disc: Number(disc) }
        : { album: album.trim() };
}

/** `Triana - (1975) El patio [FLAC]` */
function readFolder(name: string) {
    const clean = name
        .replace(/_/g, ' ')
        .replace(/\s*[[{][^\]}]*[\]}]\s*/g, ' ')
        .trim();
    const pieces = clean.split(/\s+[-–]\s+/);
    const year = /^\(?((?:19|20)\d{2})\)?$/;
    const released =
        pieces.map((piece) => year.exec(piece)?.[1]).find(Boolean) ??
        /^\(?((?:19|20)\d{2})\)?[\s.-]+\S/.exec(clean)?.[1] ??
        /\(((?:19|20)\d{2})\)/.exec(clean)?.[1];
    const words = pieces
        .filter((piece) => !year.test(piece))
        .map((piece) =>
            piece
                .replace(/\s*\((?:19|20)\d{2}\)\s*/, ' ')
                .replace(/^(?:19|20)\d{2}[\s.-]+(?=\S)/, '')
                .trim(),
        )
        .filter(Boolean);

    return words.length > 1
        ? { artist: words[0], album: words.slice(1).join(' - '), released }
        : // `1989` is also a title
          { album: words[0] ?? clean, released: words[0] && released };
}

/** What the name of a file and its folders say: `Triana/El patio/CD1/03 - Recuerdos de una noche.flac` */
export function readNames(name: string, path: string): INames {
    const folders = path.split('/').filter(Boolean);
    const disc = DISC.exec(folders.at(-1) ?? '')?.[1];

    if (disc) {
        folders.pop();
    }

    const [last, before] = [folders.at(-1), folders.at(-2)];
    const around = last && !NOBODY.test(last) ? readFolder(last) : undefined;
    const artist = around?.artist ?? (around && before && !NOBODY.test(before) ? before.replace(/_/g, ' ') : undefined);

    const bare = name
        .replace(/\.[a-z0-9]{2,5}$/i, '')
        .replace(/_/g, ' ')
        .trim();
    const [numbers, ofDisc, track] = NUMBERS.exec(bare) ?? [];
    const pieces = bare.slice(numbers?.length ?? 0).split(/\s+[-–]\s+/);
    // `Triana - Abre la puerta`, or with the number in the middle
    const own = artist && pieces.length > 1 && keyOf(pieces[0]) === keyOf(artist) ? pieces.slice(1) : pieces;
    const [middle] = own.length > 1 ? (/^\d{1,3}$/.exec(own[0]) ?? []) : [];

    return {
        whole: UNCLEAR.test(numbers ?? '') ? bare : undefined,
        title: (middle ? own.slice(1) : own).join(' - ').trim() || bare,
        disc: disc || ofDisc ? Number(disc ?? ofDisc) : undefined,
        track: middle || track ? Number(middle ?? track) : undefined,
        folder: folders.join('/'),
        album: around?.album,
        artist,
        released: around?.released,
    };
}
