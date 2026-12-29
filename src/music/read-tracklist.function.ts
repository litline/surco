import { keyOf } from './key-of.function';

export interface IMark {
    /** Seconds from the start of the video */
    start: number;
    text: string;
}

export interface INamedSong {
    title: string;
    /** As it is written: `Triana feat. Lole` */
    artist?: string;
}

const TIME = String.raw`(?:\d{1,2}:)?\d{1,3}:\d{2}(?![\d:])`;
/** `00:00`, `[00:00]`, and `(00:00 - 03:20)`: only the first one counts */
const TIMES = new RegExp(
    String.raw`[([]\s*(?<![\d:])(${TIME})(?:\s*[-–—]\s*${TIME})?\s*[)\]]|(?<![\d:])(${TIME})(?:\s*[-–—]\s*${TIME})?`,
);
const NUMBER = /^\D{0,2}?0*(\d{1,3})\b[\s.)\]:ºª-]*/;
const BEFORE = /^[\s\-–—|·•:.,~>►▶♪♫*]+/u;
const BEHIND = /[\s\-–—|·•:,~*]+$/u;
const DASH = /\s+[-–—]\s+/;
/** With fewer, it is only somebody that talks about a moment of the video */
const FEW = 2;
/** A list of songs starts with the video, or after a short introduction */
const INTRO = 120;
/** Of the lines, to believe that they say who sings */
const MOST = 0.8;
/** A longer one is not the title of a song */
const LONG = 200;

const toSeconds = (time: string) => time.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);

/** `1. Uno`, `2. Dos`: only when all of them have their number. `99 Red Balloons` is a title */
function withoutNumbers(marks: IMark[]): IMark[] {
    const numbered = marks.every(({ text }, index) => {
        const [found, number] = NUMBER.exec(text) ?? [];

        return Number(number) === index + 1 && found!.length < text.length;
    });

    return numbered ? marks.map(({ start, text }) => ({ start, text: text.replace(NUMBER, '') })) : marks;
}

/** The songs of a video, as people write them in its description: `03:15 Recuerdos de una noche` */
export function readTracklist(description: string, duration = Infinity): IMark[] {
    const blocks: IMark[][] = [[]];

    for (const line of description.split(/\r?\n/)) {
        const [found, inside, bare] = TIMES.exec(line) ?? [];
        const time = inside ?? bare;
        // The number can be before the time, and the title after it
        const text = found && line.replace(found, ' ').replace(BEFORE, '').replace(BEHIND, '').replace(/\s+/g, ' ');

        if (!text || !/[\p{L}\p{N}]/u.test(text)) {
            continue;
        }

        const start = toSeconds(time!);
        const last = blocks.at(-1)!.at(-1);

        // The time goes back: it is another list, or how long each song is
        if (last && start <= last.start) {
            blocks.push([]);
        }

        blocks.at(-1)!.push({ start, text: text.slice(0, LONG) });
    }

    const lists = blocks.filter((marks) => marks.length >= FEW && marks[0].start <= INTRO && marks.at(-1)!.start < duration);

    return withoutNumbers(lists.sort((one, other) => other.length - one.length)[0] ?? []);
}

/** `Triana - Abre la puerta`, when nearly all of them are like that. `owner`: whose is the video, if it is known */
export function nameSongs(lines: string[], owner?: string): INamedSong[] {
    const pieces = lines.map((line) => line.split(DASH).filter(Boolean));
    const pairs = pieces.filter(({ length }) => length > 1);

    if (lines.length < FEW || pairs.length < lines.length * MOST) {
        return lines.map((title) => ({ title }));
    }

    const [first, last] = [pairs.map((pair) => keyOf(pair[0])), pairs.map((pair) => keyOf(pair.at(-1)!))];
    const count = (names: string[]) => new Set(names).size;

    // `Sevilla - Parte 1`, `Sevilla - Parte 2`
    if (owner && count(first) === 1 && first[0] !== keyOf(owner)) {
        return lines.map((title) => ({ title }));
    }

    // `Abre la puerta - Triana`: who sings comes back, and a title does not
    const isBehind =
        count(first) > 1 &&
        (count(last) < count(first) || (!!owner && last.filter((one) => one === keyOf(owner)).length > last.length / 2));

    return pieces.map((all) => {
        if (all.length < 2) {
            return { title: all[0] };
        }

        return isBehind
            ? { title: all.slice(0, -1).join(' - '), artist: all.at(-1) }
            : { title: all.slice(1).join(' - '), artist: all[0] };
    });
}
