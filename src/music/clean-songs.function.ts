import { CatalogName } from './catalog-name.interface';
import { CleanRule, IAlias, ICleanedText, ICleaning, IReplacement, ISongText } from './cleaning.interface';
import { looseKeyOf } from './key-of.function';
import { toReader } from './read-pattern.function';
import { splitArtists, uniqueNames } from './split-artists.function';
import { stripAds } from './strip-ads.function';
import { bareName, compareWithFile, isOwn, titleOfFile } from './title-of-file.function';

export interface ISongToClean extends ISongText {
    fileName: string;
}

export interface ICleanedSong {
    text: ICleanedText;
    /** The rules that found something in it */
    hits: Set<CleanRule>;
}

interface IWork extends ICleanedText {
    raw: string;
    file: string;
    credits: string[];
    aliases: IAlias[];
    hits: Set<CleanRule>;
}

interface IContext {
    works: IWork[];
    artist: string;
    album: string;
    /** How each artist is written, by its loose key */
    known: Map<string, string>;
    /** Only the ones of the catalogue */
    catalog: Map<string, string>;
}

const NUMBER = /^[([]?(\d{1,3})[)\]]?(\s*[-–—._)]+\s*|\s+)(?=\S)/;
const DECIMAL = /^[1-9]\d*[.,]\d/;
const NO_TITLE = /^(?:track|pista|audio\s?track|canci[oó]n|title|t[ií]tulo)\s*[-_#]?\s*\d+$/i;
const DASH = /\s+[-–—]\s+|\s*[–—]\s+/g;
const QUOTED = /^(.+?)\s+["“«]([^"”»]+)["”»]?$/;
/** What goes behind a dash and is not a title: `Sevilla - Parte 2` */
const VERSION =
    /^(?:\d+$|(?:part|parte|pt|vol|volumen|remix|re-?master|live|en vivo|(?:en )?directo|versi[oó]n|intro|outro|interludio|ac[uú]stic|acoustic|instrumental|ac+ap+el+a|demo|bonus|edit|radio|dub|mix|extended|original)(?:\b|[a-z]*\b)|\S+ (?:remix|mix|version|edit)\b)/i;
const GUESTS =
    /\s*[([]\s*(?:con|with|feat\.?|ft\.?|featuring|colaboran?|colaboraci[oó]n(?:es)?\s+de)\s+([^()[\]]+)[)\]]/i;
const GUESTS_BEHIND = /\s+(?:feat\.?|ft\.?|featuring)\s+(.+)$/i;
const AND = /\s*[,;/]+\s*|\s+(?:y|e|and|&)\s+|\s+-\s+(?:colaboran?\s+)?/i;
const MAKERS =
    /\s*[([]\s*((?:prod|compuest|compos|mezclad|mixed by|masteri[sz]ad|mastered by|i\w*trumental (?:cedida|por|by))[^()[\]]*)[)\]]/i;
const JOINED = /\s+(?:&|y|e|and|x|con|vs\.?)\s+/i;
/** `Kami aka Kiki Sound`, `Bls (a.k.a. Rigor Mortis)`. What is in brackets behind is not a name */
const ALIAS = /^(.+?)\s*[([]?\s*\b(?:aka|a\.k\.a\.?)\s+([^()[\]]+?)\s*[)\]]?(?:\s*[([].*)?$/i;
const TOGETHER = /\s+(?:&|y|e|and|x|vs\.?)\s+|\s*[,/]\s*/i;
/** As it is cut by the oldest tags, which only have room for this. A space at the end is not seen */
const ROOM = [28, 30];
const ALWAYS = /^(?:II|III|IV|VII|VIII|IX|XI|XII|DJ|MC|EP|LP|TV|USA|EEUU|(?:\p{L}\.){2,}\p{L}?)$/iu;

/** Nearly the whole record. Two of three can be by chance */
const isMost = (count: number, total: number) => count >= Math.max(3, total * 0.6);
const inBrackets = /\s*[([][^)\]]*[)\]]?/g;

/** What is left after taking something out of a title */
const tidy = (title: string) =>
    title
        .replace(/\(\s*\)|\[\s*\]/g, ' ')
        .replace(/\s+/g, ' ')
        .replace(/^[\s\-–—|,;:]+|[\s\-–—|,;:]+$/g, '');

function write(work: IWork, rule: CleanRule, title: string) {
    const clean = tidy(title);

    // A title is never lost
    if (clean && clean !== work.title) {
        work.title = clean;
        work.hits.add(rule);
    }
}

/** By its dashes, but not by the ones that are in brackets */
export function splitTitleByDash(title: string): string[] {
    const pieces: string[] = [];
    let start = 0;

    for (const { 0: dash, index } of title.matchAll(DASH)) {
        const before = title.slice(0, index);

        if ((before.match(/[([]/g)?.length ?? 0) <= (before.match(/[)\]]/g)?.length ?? 0)) {
            pieces.push(title.slice(start, index));
            start = index + dash.length;
        }
    }

    return [...pieces, title.slice(start)].map((piece) => piece.trim()).filter(Boolean);
}

/** What the file says, without what the record already does */
const inFile = ({ file, artists, track }: IWork, { artist, album }: IContext) =>
    titleOfFile(file, { artist, title: album, artists, track });

/** Nobody has corrected them: all of them are called as their files */
function takeFiles(context: IContext) {
    for (const work of context.works) {
        const { title, track } = inFile(work, context) ?? {};

        if (title) {
            work.track = NO_TITLE.test(work.title) ? (track ?? work.track) : (work.track ?? track);
            write(work, 'files', title);
        }
    }
}

/**
 * `Track 7` is not a title, and neither is the same one in nearly every song. The name of the file may have one, and it
 * also knows better which one it is
 */
function nameSongs(context: IContext) {
    const { works } = context;
    const times = new Map<string, number>();

    works.forEach(({ title }) => times.set(looseKeyOf(title), (times.get(looseKeyOf(title)) ?? 0) + 1));

    for (const work of works) {
        if (isMost(times.get(looseKeyOf(work.title))!, works.length)) {
            const { title, track } = inFile(work, context) ?? {};

            if (title) {
                write(work, 'unnamed', title);
                work.track = track ?? work.track;
            }

            continue;
        }

        const [found, number] = NUMBER.exec(work.file) ?? [];
        const title = work.file.slice(found?.length ?? 0);

        if (NO_TITLE.test(work.title) && title && !NO_TITLE.test(title) && !/^\d+$/.test(title)) {
            write(work, 'unnamed', title);
            work.track = number ? Number(number) : work.track;
        }
    }
}

/** The number of the song, when the song or the rest of the record say that it is one. `4 minutos` is a title */
function takeNumbers({ works }: IContext) {
    const numbered = works.filter(({ title }) => NUMBER.test(title)).length;

    for (const work of works) {
        // `06 - 06 - Ternera podrida`
        for (let times = 0; times < 2; times++) {
            const [found, number, sign] = NUMBER.exec(work.title) ?? [];

            if (!found || DECIMAL.test(work.title)) {
                break;
            }

            const clear = !!sign.trim() || number.startsWith('0');
            const isTrack = Number(number) === work.track;
            const right = isTrack
                ? clear || (works.length > 1 && numbered >= works.length / 2)
                : times === 0 && isMost(numbered, works.length) && (clear || !work.track);

            if (!right) {
                break;
            }

            work.track ??= Number(number) || undefined;
            write(work, 'number', work.title.slice(found.length));
        }
    }
}

/** `Fiesta Veraniega (con Kase.O) - Kami.mp3`: the song only says how it is called, and the file also who plays it */
function askFiles({ works, known }: IContext) {
    for (const work of works) {
        const pieces = work.artists.length ? [] : splitTitleByDash(work.file.replace(NUMBER, ''));
        const place = pieces.findIndex((piece) => {
            const keys = [piece, piece.replace(inBrackets, '')].map(looseKeyOf);

            return keys.includes(looseKeyOf(work.title));
        });
        const name = tidy((pieces[1 - place] ?? '').replace(inBrackets, ''));

        if (pieces.length === 2 && place >= 0 && name && !VERSION.test(name)) {
            work.artists = splitArtists([name]).map((one) => known.get(looseKeyOf(one)) ?? one);
            work.hits.add('artist');
        }
    }
}

/** What the whole record does tells apart who plays from what it is called. Without anything clear, it stays */
function takeArtists({ works, artist, album, known }: IContext) {
    const ownOf = ({ artists }: IWork) =>
        new Set([artist, ...artists].flatMap((name) => [name, ...name.split(JOINED)]).map(looseKeyOf).filter(Boolean));
    const quotes = isMost(works.filter(({ title }) => QUOTED.test(title)).length, works.length);
    const isAlbum = (piece = '') => !!piece && looseKeyOf(piece) === looseKeyOf(album);
    const rows = works.map((work) => ({ work, pieces: splitTitleByDash(work.title) }));
    const signed = isMost(rows.filter(({ pieces }) => pieces.length > 1 && isAlbum(pieces.at(-1))).length, rows.length);
    const pairs: { work: IWork; left: string; right: string }[] = [];
    const give = (work: IWork, title: string, name: string) => {
        const before = work.title;

        write(work, 'artist', title);

        if (work.title !== before && !ownOf(work).has(looseKeyOf(name))) {
            work.artists = splitArtists([name]).map((one) => known.get(looseKeyOf(one)) ?? one);
        }
    };

    for (const row of rows) {
        const { work } = row;
        const own = ownOf(work);
        let { pieces } = row;

        if (pieces.length === 1 && quotes) {
            pieces = QUOTED.exec(work.title)?.slice(1) ?? pieces;
        }

        // `Capaz - Mejor vete - Semillas`, in `Semillas`. With only two, it can be the song that gives it its name
        if (isAlbum(pieces.at(-1)) && (pieces.length > 2 || (pieces.length > 1 && signed))) {
            pieces = pieces.slice(0, -1);
            write(work, 'artist', pieces.join(' - '));
        }

        if (pieces.length > 1 && own.has(looseKeyOf(pieces[0]))) {
            write(work, 'artist', pieces.slice(1).join(' - '));
        } else if (pieces.length > 1 && isOwn(own, pieces.at(-1)!)) {
            write(work, 'artist', pieces.slice(0, -1).join(' - '));
        } else if (pieces.length === 2 && !VERSION.test(pieces[1])) {
            pairs.push({ work, left: pieces[0], right: pieces[1] });
        }
    }

    const isKnown = (name: string) => [name, ...(ALIAS.exec(name)?.slice(1) ?? [])].some((one) => known.has(looseKeyOf(one)));
    const one = (side: 'left' | 'right') => new Set(pairs.map((pair) => looseKeyOf(pair[side]))).size === 1;
    const count = (side: 'left' | 'right') => pairs.filter((pair) => isKnown(pair[side])).length;

    if (isMost(pairs.length, works.length)) {
        // `Título - Artista` is less usual: something has to say it
        const behind = (one('right') && !one('left')) || (!one('left') && count('right') > count('left'));

        pairs.forEach(({ work, left, right }) => (behind ? give(work, left, right) : give(work, right, left)));

        return;
    }

    for (const { work, left, right } of pairs) {
        if (isKnown(left) !== isKnown(right)) {
            give(work, ...((isKnown(left) ? [right, left] : [left, right]) as [string, string]));
        } else if (!work.artists.length) {
            give(work, right, left);
        }
    }
}

/** `el hijo adoptado de jacques me`. The name of the file can have the rest */
function completeTitles({ works }: IContext) {
    for (const work of works) {
        const key = looseKeyOf(work.title);

        if (work.raw.length >= ROOM[0] && work.raw.length <= ROOM[1] && key) {
            const file = stripAds(work.file).replace(NUMBER, '');
            const whole = [...splitTitleByDash(file), file]
                .map((piece) => piece.replace(NUMBER, ''))
                .find((piece) => looseKeyOf(piece).startsWith(key));

            // `Orejas al lobo 1` is only another copy of the file
            if (whole && /\p{L}/u.test(looseKeyOf(whole).slice(key.length))) {
                write(work, 'cut', whole);
            }
        }
    }
}

/** `sol`, in `01 - Sol de invierno.mp3` */
function takeLonger(context: IContext) {
    for (const work of context.works) {
        const { title } = inFile(work, context) ?? {};

        if (title && compareWithFile(work.title, title, work.raw) === 'more') {
            write(work, 'longer', title);
        }
    }
}

/** `(con Zatu y Shotta)`: they go with the artists. `(con amor)` does not */
function takeGuests({ works, known }: IContext) {
    for (const work of works) {
        const guests: string[] = [];
        let title = work.title;

        for (let found; (found = GUESTS.exec(title) ?? GUESTS_BEHIND.exec(title)); ) {
            const names = known.has(looseKeyOf(found[1])) ? [found[1]] : found[1].split(AND).map((name) => name.trim());
            // `(con Shotta, remix)`
            const [version, people] = [names.filter((name) => VERSION.test(name)), names.filter((name) => name && !VERSION.test(name))];

            if (!/^[^\p{L}]*[\p{Lu}\p{N}]/u.test(people[0] ?? '') || !title.slice(0, found.index).trim()) {
                break;
            }

            guests.push(...people);
            title =
                title.slice(0, found.index) +
                (version.length ? ` (${version.join(', ')})` : '') +
                title.slice(found.index + found[0].length);
        }

        if (guests.length) {
            const keys = new Set(guests.map(looseKeyOf));
            // `Día Sexto/Jeanette` already had her
            const own = work.artists.flatMap((name) => {
                const names = name.split('/').map((one) => one.trim());

                return names.some((one) => keys.has(looseKeyOf(one))) ? names : [name];
            });

            write(work, 'guests', title);
            work.artists = uniqueNames([...own, ...guests].map((name) => known.get(looseKeyOf(name)) ?? name));
        }
    }
}

/** Two names of the same artist are not one name. Whether it is true, somebody has to say it */
function takeAliases({ works, known }: IContext) {
    for (const work of works) {
        const artists = work.artists.map((name) => {
            const [, artist, other] = ALIAS.exec(name) ?? [];

            if (!artist) {
                return name;
            }

            const [one, another] = [artist, other].map((written) => known.get(looseKeyOf(written)) ?? written);

            work.hits.add('aliases');

            // The catalogue may already know it
            if (looseKeyOf(one) !== looseKeyOf(another)) {
                work.aliases.push({ artist: one, other: another });
            }

            return one;
        });

        work.artists = work.hits.has('aliases') ? uniqueNames(artists) : work.artists;
    }
}

/** `Kami` of `Kami aka Kiki Sound` */
export const withoutAlias = (name: string) => ALIAS.exec(name)?.[1] ?? name;

/** `Green Valley & Kamikaze`: with one of them known, they are two. Unless both together are somebody */
function splitTogether({ works, catalog, known }: IContext) {
    for (const work of works) {
        const artists = work.artists.flatMap((name) => {
            const names = name.split(TOGETHER).map((one) => one.trim());

            return !catalog.has(looseKeyOf(name)) && names.every(Boolean) && names.some((one) => known.has(looseKeyOf(one)))
                ? names.map((one) => known.get(looseKeyOf(one)) ?? one)
                : [name];
        });

        if (artists.length > work.artists.length) {
            work.artists = uniqueNames(artists);
            work.hits.add('split');
        }
    }
}

/** `[prod. Acción Sánchez]`: it goes to the credits of the record */
function takeCredits({ works }: IContext) {
    for (const work of works) {
        for (let found; (found = MAKERS.exec(work.title)) && found.index; ) {
            work.credits.push(found[1].trim().replace(/^(\p{L}+\.)(?=\S)/u, '$1 '));
            write(work, 'credits', work.title.replace(found[0], ' '));
        }
    }
}

const isShouted = (text: string) => /\p{Lu}{2}/u.test(text) && text === text.toUpperCase();

/** As it is written in Spanish: only the first letter, and the names that are known */
function calm(title: string, known: Map<string, string>) {
    let text = title
        .split(/(\s+|[()[\]"“”«»¿?¡!,;:/]+)/)
        .map((word) => (ALWAYS.test(word) ? word.toUpperCase() : word.toLowerCase()))
        .join('');

    // One word alone can be any word: `Capaz`
    for (const name of known.values()) {
        const place = /[^\p{L}]|^\p{Lu}+$/u.test(name) ? text.toLowerCase().indexOf(name.toLowerCase()) : -1;
        const around = (at: number) => /[\p{L}\p{N}]/u.test(text[at] ?? '');

        if (place >= 0 && name.length > 2 && !around(place - 1) && !around(place + name.length)) {
            text = text.slice(0, place) + name + text.slice(place + name.length);
        }
    }

    return text;
}

const raise = (title: string) => title.replace(/^[^\p{L}\p{N}]*\p{L}/u, (first) => first.toUpperCase());

function calmTitles({ works, known }: IContext) {
    const shouts = ({ title }: IWork) => isShouted(title.replace(inBrackets, '') || title);
    const most = works.filter(shouts).length >= works.length / 2 && works.length > 2;

    for (const work of works) {
        // `SFDK` alone may be written like that
        const loud = shouts(work) && (most || work.title.length > 5);

        if (loud || work.title === work.title.toLowerCase()) {
            const title = raise(loud ? calm(work.title, known) : work.title);

            if (title !== work.title) {
                work.title = title;
                work.hits.add('capitals');
            }
        }
    }
}

/** As they are already written in the catalogue */
function nameArtists({ works, catalog }: IContext) {
    for (const work of works) {
        const artists = work.artists.map((name) => catalog.get(looseKeyOf(name)) ?? name);

        if (artists.some((name, index) => name !== work.artists[index])) {
            work.artists = uniqueNames(artists);
            work.hits.add('names');
        }
    }
}

/** Nothing when what is looked for is not whole yet */
export function toReplacer({ find, by, regex }: IReplacement): ((title: string) => string) | undefined {
    if (!find) {
        return undefined;
    }

    try {
        const what = new RegExp(regex ? find : find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');

        return (title) => {
            const next = regex ? title.replace(what, by) : title.replace(what, () => by);

            return (next !== title && tidy(next)) || title;
        };
    } catch {
        return undefined;
    }
}

const STEPS: [CleanRule, (context: IContext) => void][] = [
    ['files', takeFiles],
    ['unnamed', nameSongs],
    [
        'ads',
        ({ works }) => works.forEach((work) => stripAds(work.title) !== work.title && write(work, 'ads', stripAds(work.title))),
    ],
    [
        'underscores',
        ({ works }) =>
            works.forEach((work) => /^\S*_\S*$/.test(work.title) && write(work, 'underscores', work.title.replace(/_+/g, ' '))),
    ],
    ['number', takeNumbers],
    ['artist', askFiles],
    ['artist', takeArtists],
    // `Triana - 04 - Sé de un lugar`: it was behind the artist
    ['number', takeNumbers],
    ['cut', completeTitles],
    ['longer', takeLonger],
    ['guests', takeGuests],
    ['aliases', takeAliases],
    ['split', splitTogether],
    ['credits', takeCredits],
    ['capitals', calmTitles],
    ['names', nameArtists],
];

/** How each name is written, by its loose key */
export const toNames = (names: CatalogName[]) =>
    // The first one stays: the catalogue goes before
    new Map(
        names
            .map((one): [string, string] => (typeof one === 'string' ? [looseKeyOf(one), one] : [looseKeyOf(one.name), one.artist]))
            .filter(([key]) => key)
            .reverse(),
    );

/**
 * Cleans the songs of a record together: what is a mistake in all of them can be the title of one alone.
 * `catalog` are the artists that there are, as they are written
 */
export function cleanSongs(
    { artist, title, songs }: { artist: string; title: string; songs: ISongToClean[] },
    { rules, replacements, pattern, names }: ICleaning,
    catalog: CatalogName[],
): ICleanedSong[] {
    const read = pattern && toReader(pattern);
    const works = songs.map(({ fileName, ...text }): IWork => {
        const file = bareName(fileName);

        return {
            ...text,
            ...read?.(pattern!.from === 'file' ? file : text.title),
            ...{ raw: text.title, file, credits: [], aliases: [], hits: new Set() },
        };
    });
    const context: IContext = {
        ...{ works, artist, album: title, catalog: toNames(catalog) },
        known: toNames([...catalog, ...names, artist, ...songs.flatMap(({ artists }) => artists)]),
    };

    STEPS.forEach(([rule, step]) => rules.includes(rule) && step(context));

    const replacers = replacements.map(toReplacer);

    return works.map(({ raw: _raw, file: _file, credits, aliases, hits, credit: _credit, ...text }) => {
        const name = replacers.reduce((now, replace) => replace?.(now) ?? now, text.title);

        return {
            text: {
                ...{ ...text, title: name },
                ...(credits.length && { credit: `${name}: ${credits.join('; ')}` }),
                ...(aliases.length && { aliases }),
            },
            hits,
        };
    });
}

/** Titles that still have something strange, for somebody to look at them */
export const findDoubts = (titles: string[]) =>
    titles.filter((title) => {
        const pieces = splitTitleByDash(title);

        return (pieces.length > 1 && !VERSION.test(pieces.at(-1)!)) || /^\d{1,3}\s*[-–—._)]+\s*\p{L}{2}/u.test(title);
    });
