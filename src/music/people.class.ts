import type { ArtistRef, KnownArtist } from '../package';

import { IAlbumDraft } from './album-draft.interface';
import { CatalogName } from './catalog-name.interface';
import { keyOf } from './key-of.function';
import { labelOf } from './label-of.function';

/** An artist of the catalogue or, without an id, another one with the name of one of them that is not saved yet */
export type IPerson = Omit<KnownArtist, 'id'> & { id?: string };

/** Somebody that a record says, and who it is */
export interface IWho {
    /** As it is written */
    name: string;
    /**
     * `unsure`: several can be it, and nobody has said which one. `stranger`: there is only one, but it does not seem to
     * be it
     */
    state: 'known' | 'new' | 'stranger' | 'unsure';
    /** Who it is or, until somebody says it, who it probably is */
    person?: IPerson;
}

/** Years between what an artist has and a record, to think that it is not of the same one */
const FAR = 20;
const YEAR = /^\d{4}/;

const artistsOf = ({ artist, songs }: IAlbumDraft) => [artist, ...songs.flatMap(({ artists }) => artists)].filter((name) => name.trim());

/** `Rock` and `Rock andaluz` can be of the same one */
const isAlike = (one: string, other: string) => keyOf(one).includes(keyOf(other)) || keyOf(other).includes(keyOf(one));

/** Other genres, and of another time. One of them alone says nothing */
function isStrange({ released, songs }: IAlbumDraft, { genres = [], from, to }: IPerson) {
    const own = songs.flatMap((song) => song.genres);
    const [year] = YEAR.exec(released) ?? [];
    const years = [...(year ? [Number(year)] : []), ...songs.flatMap((song) => song.year ?? [])];

    return (
        !!own.length &&
        !!genres.length &&
        !own.some((one) => genres.some((other) => isAlike(one, other))) &&
        !!years.length &&
        from !== undefined &&
        to !== undefined &&
        (Math.min(...years) - to > FAR || from - Math.max(...years) > FAR)
    );
}

/** The artists that there are, and which one is each name. Two can have the same one, but never the same label */
export class People {
    private readonly byKey = new Map<string, IPerson[]>();
    private readonly byLabel = new Map<string, IPerson>();
    /**
     * How each one is written, and what else it is called. A name of several is only itself: who it is has to be said
     */
    public readonly names: CatalogName[];

    constructor(public readonly all: IPerson[] = []) {
        const written = new Map<string, string>();

        for (const person of all) {
            this.byLabel.set(keyOf(labelOf(person)), person);

            for (const name of new Set([person.name, ...(person.names ?? [])])) {
                const same = this.byKey.get(keyOf(name)) ?? [];

                this.byKey.set(keyOf(name), same.includes(person) ? same : [...same, person]);
                written.set(keyOf(name), written.get(keyOf(name)) ?? name);
            }
        }

        this.names = [
            ...all.map(labelOf),
            ...[...this.byKey].flatMap(([key, [person, another]]): CatalogName[] => {
                const name = written.get(key)!;

                return this.byLabel.has(key) ? [] : [another ? name : { name, artist: labelOf(person) }];
            }),
        ];
    }

    /** Everybody that this name can be. With what tells it apart, only one */
    public called(name: string): IPerson[] {
        const exact = this.byLabel.get(keyOf(name));

        return exact?.detail ? [exact] : (this.byKey.get(keyOf(name)) ?? []);
    }

    public has(label: string): boolean {
        return this.byLabel.has(keyOf(label));
    }

    /** The name that one more could also have, when somebody already has it */
    public sharedName(name: string): string | undefined {
        const [person] = this.called(name);

        return person && (this.byLabel.has(keyOf(name)) ? this.byLabel.get(keyOf(name))!.name : name.trim());
    }

    /** Everybody with the name of this one */
    public namesakes({ name }: Pick<IPerson, 'name'>): IPerson[] {
        return this.byKey.get(keyOf(name)) ?? [];
    }

    public who(name: string, album: IAlbumDraft): IWho {
        const found = this.called(name);
        const said = album.who?.[keyOf(name)];
        const own = this.byLabel.get(keyOf(name));

        if (!found.length) {
            return { name, state: 'new' };
        }

        if (said !== undefined && (own || found.length === 1)) {
            return { name, state: said ? 'known' : 'unsure', person: own ?? found[0] };
        }

        if (found.length === 1) {
            const [person] = found;
            const strange =
                !!album.strangers?.some((one) => keyOf(one) === keyOf(name)) ||
                (keyOf(name) === keyOf(album.artist) && isStrange(album, person));

            // Who was made by saying that it is another one is not doubted
            return { name, state: strange && person.id && !person.detail ? 'stranger' : 'known', person };
        }

        const there = found.filter((person) => this.certain(album).includes(person));

        return there.length === 1
            ? { name, state: 'known', person: there[0] }
            : { name, state: 'unsure', person: this.likely(found, name, album) };
    }

    /** Each one that somebody has to look at, once */
    public doubts(album: IAlbumDraft): IWho[] {
        return [...new Map(artistsOf(album).map((name) => [keyOf(name), name])).values()]
            .map((name) => this.who(name, album))
            .filter(({ state }) => state === 'unsure' || state === 'stranger');
    }

    /** It can not be published until somebody says who they are */
    public unsure(album: IAlbumDraft): IWho[] {
        return this.doubts(album).filter(({ state }) => state === 'unsure');
    }

    /** As the API wants it. A name is enough when only one can be it */
    public refOf(name: string, album: IAlbumDraft): ArtistRef {
        const { person, state } = this.who(name, album);

        if (!person) {
            return name.trim();
        }

        if (!person.id) {
            return { name: person.name, detail: person.detail! };
        }

        if (state === 'unsure') {
            return { id: person.id, unsure: true };
        }

        return this.called(name).length > 1 || album.who?.[keyOf(name)] ? { id: person.id } : name.trim();
    }

    /** What tells apart one more with this name, until somebody writes something better */
    public nextDetail(name: string): string {
        for (let number = 2; ; number++) {
            if (!this.byLabel.has(keyOf(labelOf({ name, detail: `${number}` })))) {
                return `${number}`;
            }
        }
    }

    /** The ones of this record that nobody doubts */
    private certain(album: IAlbumDraft) {
        return artistsOf(album).flatMap((name) => {
            const found = this.called(name);
            const own = this.byLabel.get(keyOf(name));

            return found.length === 1 ? found : album.who?.[keyOf(name)] && own ? [own] : [];
        });
    }

    /** Who has played with the others of this record or, if nobody has, who has more songs */
    private likely(found: IPerson[], name: string, album: IAlbumDraft) {
        const company = new Set(
            artistsOf(album)
                .filter((other) => keyOf(other) !== keyOf(name))
                .flatMap((other) => this.called(other).flatMap(({ id }) => id ?? [])),
        );
        const shared = ({ with: others = [] }: IPerson) => others.filter((id) => company.has(id)).length;

        return [...found].sort((one, other) => shared(other) - shared(one) || other.songs - one.songs)[0];
    }
}

export const NOBODY = new People();
