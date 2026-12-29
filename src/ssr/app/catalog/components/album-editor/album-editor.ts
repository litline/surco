import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, model, output, signal, TemplateRef } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton, LlIconButton } from '@litline/design/button';
import { LlCheckbox } from '@litline/design/checkbox';
import { LlOption } from '@litline/design/core';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlIcon } from '@litline/design/icon';
import { LlInput } from '@litline/design/input';
import { LL_REORDER, LlReorderEvent } from '@litline/design/reorder';
import { LlSelect } from '@litline/design/select';

import { AlbumType } from '@package';

import { IAlbumDraft, ISongDraft } from '../../../../../music/album-draft.interface';
import { applyCleaning, confirmedAliases, findAliases, NO_CLEANING, toggleAlias, wasBefore } from '../../../../../music/apply-cleaning.function';
import {
    chooseYear,
    fillYears,
    moveSong,
    setWord,
    setWordsOfAll,
    setYearOfAll,
    wordsOfAll,
    wordsOfSome,
    yearOfAll,
} from '../../../../../music/change-songs.function';
import { chooseArtist } from '../../../../../music/choose-artist.function';
import { IAlias, ICleaning } from '../../../../../music/cleaning.interface';
import { ITwin } from '../../../../../music/find-twins.function';
import { findWarnings } from '../../../../../music/find-warnings.function';
import { inOrder } from '../../../../../music/in-order.function';
import { keyOf } from '../../../../../music/key-of.function';
import { sayQualities, sayQuality } from '../../../../../music/say-quality.function';
import { uniqueNames } from '../../../../../music/split-artists.function';

import { DurationPipe } from '@common/pipes/duration.pipe';

import { findMistakes } from '../../functions/album-form.function';
import { CatalogStore } from '../../stores/catalog.store';
import { ArtistFacts } from '../artist-facts/artist-facts';
import { ArtistField, INamed } from '../artist-field/artist-field';
import { ArtistQuestion } from '../artist-question/artist-question';
import { TitleCleaner } from '../title-cleaner/title-cleaner';
import { EditionComparison } from '../edition-comparison/edition-comparison';
import { WordPicker } from '../word-picker/word-picker';

const KINDS = ['genres', 'moods', 'tags'] as const;
const YEAR = /^\d{4}/;

type Kind = (typeof KINDS)[number];
/** What is written in the rest of the records that are being uploaded */
export type IWords = Record<Kind | 'artists', string[]>;

/** Nothing while it is not a year that a song can have: `201` is on its way to be `2019` */
function yearIn({ value, min, max }: HTMLInputElement) {
    const year = Number(value);

    return value !== '' && Number.isInteger(year) && year >= Number(min) && year <= Number(max) ? year : undefined;
}

/** Everything that is written about a record. The same for the ones that are proposed and for the ones that there are */
@Component({
    selector: 'app-album-editor',
    imports: [
        ...LL_FORM_FIELD_DIRECTIVES,
        ...LL_REORDER,
        ArtistFacts,
        ArtistField,
        ArtistQuestion,
        DurationPipe,
        FormsModule,
        EditionComparison,
        LlAlert,
        LlButton,
        LlCheckbox,
        LlIcon,
        LlIconButton,
        LlInput,
        LlOption,
        LlSelect,
        NgTemplateOutlet,
        TitleCleaner,
        TranslocoPipe,
        WordPicker,
    ],
    templateUrl: './album-editor.html',
    styleUrl: './album-editor.scss',
})
export class AlbumEditor {
    public readonly album = model.required<IAlbumDraft>();
    /** Once it was tried to save it: before, nothing is wrong yet */
    public readonly checked = input(false);
    /** How each song is, and what can be done with it. It receives the song */
    public readonly aside = input<TemplateRef<{ $implicit: ISongDraft }>>();
    /** There are more records, which can be cleaned like this one */
    public readonly several = input(false);
    public readonly cleanAll = output<ICleaning>();
    /** Its artists that are nearly called as another one */
    public readonly twins = input<ITwin[]>([]);
    public readonly renamed = output<ITwin>();
    /** Nobody knows them yet, but they are suggested */
    public readonly words = input<IWords>();

    protected readonly kinds = KINDS;
    protected readonly types: AlbumType[] = ['album', 'ep', 'single', 'compilation'];
    protected readonly sayQuality = sayQuality;
    private readonly catalog = inject(CatalogStore);
    protected readonly known = computed(() => {
        const [there, words] = [this.catalog.vocabulary(), this.words()];

        return Object.fromEntries(
            KINDS.map((kind) => [kind, words ? uniqueNames([...there[kind], ...words[kind]]) : there[kind]]),
        ) as Record<Kind, string[]>;
    });
    /** The song whose details are open */
    protected readonly open = signal<string | undefined>(undefined);
    /** What the songs would be with what is being written in the cleaner */
    protected readonly preview = signal<IAlbumDraft | undefined>(undefined);
    protected readonly changes = computed(() => {
        const next = new Map(this.preview()?.songs.map((song) => [song.key, song]));

        return new Map(
            this.album().songs.map((song) => {
                const will = next.get(song.key);

                return [
                    song.key,
                    {
                        was: wasBefore(song),
                        title: will && will.title !== song.title ? will.title : undefined,
                        artists:
                            will && will.artists.join() !== song.artists.join() ? will.artists.join('; ') : undefined,
                    },
                ];
            }),
        );
    });
    /** There is an address to give to MusicBrainz */
    protected readonly canCompare = computed(() => this.catalog.vocabulary().suggestions);
    protected readonly warnings = computed(() => findWarnings(this.album()));
    /** How its files sound, while they are here */
    protected readonly sound = computed(() => sayQualities(this.album().songs));
    protected readonly year = computed(() => yearOfAll(this.album().songs));
    /** The year of the record, when some songs have none. It is offered: theirs can be another one */
    protected readonly undated = computed(() => {
        const { released, songs } = this.album();
        const [year] = YEAR.exec(released) ?? [];
        const count = songs.filter((song) => !song.year).length;

        return year && count ? { year, count, all: count === songs.length } : undefined;
    });
    protected readonly yearHint = computed(() => {
        if (this.year() !== undefined) {
            return 'editor.yearsHint';
        }

        return this.album().songs.some(({ year }) => year) ? 'editor.yearsSome' : 'editor.yearsNone';
    });
    /** They were the same, and only one of them has changed */
    private readonly together = signal(false);
    protected readonly apart = computed(() => {
        const { released, songs } = this.album();
        const [year] = YEAR.exec(released) ?? [];

        return this.together() && songs.length && this.year() !== undefined && year && year !== `${this.year()}`
            ? { released: year, songs: `${this.year()}` }
            : undefined;
    });
    /** Who is who, as the songs say, and whether it is true */
    protected readonly aliases = computed(() => {
        const confirmed = confirmedAliases(this.album());

        return findAliases(this.album()).map((alias) => ({ alias, on: confirmed.includes(alias) }));
    });
    protected readonly mistakes = computed(() => (this.checked() ? findMistakes(this.album()) : []));
    /** Whose it is. Nothing while it is empty */
    protected readonly artist = computed(() => {
        const { artist } = this.album();

        return artist.trim() ? this.catalog.people().who(artist, this.album()) : undefined;
    });
    /** Its artists that several could be, or that do not seem to be who has their name */
    protected readonly doubts = computed(() => this.catalog.people().doubts(this.album()));
    protected readonly common = computed(() => {
        const { songs } = this.album();

        return Object.fromEntries(KINDS.map((kind) => [kind, wordsOfAll(songs, kind)])) as Record<
            Kind,
            string[]
        >;
    });
    protected readonly partial = computed(() => {
        const { songs } = this.album();

        return Object.fromEntries(KINDS.map((kind) => [kind, wordsOfSome(songs, kind)])) as Record<Kind, ReturnType<typeof wordsOfSome>>;
    });

    protected set(changes: Partial<IAlbumDraft>) {
        this.album.update((album) => ({ ...album, ...changes }));
    }

    /** Whoever writes it knows better than the folder and the songs */
    protected setReleased(released: string) {
        this.compareYears();
        this.set({ released, years: undefined });
    }

    protected setYear(input: HTMLInputElement) {
        const year = yearIn(input);

        this.compareYears();
        this.set({ songs: setYearOfAll(this.album().songs, year) });
        input.value = `${year ?? ''}`;
    }

    /** As soon as it is a whole year it counts, for the button that saves to be there before leaving the field */
    protected typeYear(input: HTMLInputElement) {
        if (yearIn(input) !== undefined) {
            this.setYear(input);
        }
    }

    protected typeSongYear(key: string, input: HTMLInputElement) {
        if (yearIn(input) !== undefined) {
            this.setNumber(key, 'year', input);
        }
    }

    protected fillYears(year: string) {
        this.set({ songs: fillYears(this.album().songs, Number(year)) });
    }

    protected matchYears(year: string, field: 'released' | 'songs') {
        this.set(field === 'songs' ? { songs: setYearOfAll(this.album().songs, Number(year)) } : { released: year });
        this.together.set(false);
    }

    protected chooseYear(year: string) {
        this.album.update((album) => chooseYear(album, year));
    }

    /** As if nobody had written any title in the songs */
    protected nameAsFiles() {
        const cleaning = this.album().cleaning ?? NO_CLEANING;

        this.album.update((album) =>
            applyCleaning(album, { ...cleaning, rules: [...new Set([...cleaning.rules, 'files' as const])] }, this.catalog.artistNames()),
        );
    }

    protected spread(kind: Kind, { word, on }: { word: string; on: boolean }) {
        this.set({ songs: setWord(this.album().songs, kind, word, on) });
    }

    /** In one line, as it is in the record */
    protected setTitle(key: string, field: HTMLTextAreaElement) {
        field.value = field.value.replace(/\s+/g, ' ').trim();
        this.setSong(key, { title: field.value });
    }

    private compareYears() {
        const [year] = YEAR.exec(this.album().released) ?? [];

        this.together.update((together) => together || (!!year && year === `${this.year()}`));
    }

    protected confirmAlias(alias: IAlias) {
        this.set({ aliases: toggleAlias(this.album(), alias) });
    }

    protected setCommon(kind: Kind, words: string[]) {
        this.set({ songs: setWordsOfAll(this.album().songs, kind, words) });
    }

    protected setSong(key: string, changes: Partial<ISongDraft>) {
        const songs = this.album().songs.map((song) => (song.key === key ? { ...song, ...changes } : song));

        // Only a number moves it: while a name is written, everything stays where it is
        this.set({ songs: 'disc' in changes || 'track' in changes ? songs.sort(inOrder) : songs });
    }

    protected setWords(key: string, kind: Kind, words: string[]) {
        this.setSong(key, { [kind]: words });
    }

    /** Nothing, or a number that a song can have */
    protected setNumber(key: string, field: 'disc' | 'track' | 'year', input: HTMLInputElement) {
        const value = Number(input.value);
        const valid = Number.isInteger(value) && value >= Number(input.min) && value <= Number(input.max);
        const none = field === 'disc' ? 1 : undefined;

        this.setSong(key, { [field]: input.value && valid ? value : none });
        input.value = `${(input.value && valid ? value : none) ?? ''}`;
    }

    protected setArtist({ names: [artist], sure }: INamed) {
        const people = this.catalog.people();

        // Another one with the same name: it is also who plays its songs
        if (sure && people.called(this.album().artist).some((one) => people.sharedName(sure) === one.name)) {
            this.answer(this.album().artist, sure);
        } else {
            this.set({ artist, ...this.know(sure) });
        }
    }

    protected setArtists(key: string, { names, sure }: INamed) {
        this.setSong(key, { artists: names });
        this.set(this.know(sure));
    }

    /** Who somebody with this name is, in the whole record */
    protected answer(name: string, label: string) {
        this.album.update((album) => chooseArtist(album, name, label));
    }

    private know(sure?: string): Partial<IAlbumDraft> {
        return sure ? { who: { ...this.album().who, [keyOf(sure)]: true } } : {};
    }

    protected move({ from, to }: LlReorderEvent) {
        this.set({ songs: moveSong(this.album().songs, from, to) });
    }

    /** The first song of each disc, when there is more than one */
    protected startsDisc(index: number) {
        const { songs } = this.album();

        return songs.at(-1)!.disc !== songs[0].disc && songs[index].disc !== songs[index - 1]?.disc;
    }

    protected toggle(key: string) {
        this.open.update((open) => (open === key ? undefined : key));
    }
}
