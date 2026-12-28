import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, model, output, signal, TemplateRef } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LL_AUTOCOMPLETE } from '@litline/design/autocomplete';
import { LlIconButton } from '@litline/design/button';
import { LlCheckbox } from '@litline/design/checkbox';
import { LlOption } from '@litline/design/core';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlIcon } from '@litline/design/icon';
import { LlInput } from '@litline/design/input';
import { LL_REORDER, LlReorderEvent } from '@litline/design/reorder';
import { LlSelect } from '@litline/design/select';

import { AlbumType } from '@package';

import { IAlbumDraft, ISongDraft } from '../../../../../music/album-draft.interface';
import { confirmedAliases, findAliases, toggleAlias, wasBefore } from '../../../../../music/apply-cleaning.function';
import { moveSong, setWordsOfAll, wordsOfAll } from '../../../../../music/change-songs.function';
import { IAlias, ICleaning } from '../../../../../music/cleaning.interface';
import { findWarnings } from '../../../../../music/find-warnings.function';
import { inOrder } from '../../../../../music/in-order.function';
import { keyOf } from '../../../../../music/key-of.function';
import { uniqueNames } from '../../../../../music/split-artists.function';

import { DurationPipe } from '@common/pipes/duration.pipe';

import { findMistakes } from '../../functions/album-form.function';
import { CatalogStore } from '../../stores/catalog.store';
import { TitleCleaner } from '../title-cleaner/title-cleaner';
import { WordPicker } from '../word-picker/word-picker';

const KINDS = ['genres', 'moods', 'tags'] as const;

/** Everything that is written about a record. The same for the ones that are proposed and for the ones that there are */
@Component({
    selector: 'app-album-editor',
    imports: [
        ...LL_AUTOCOMPLETE,
        ...LL_FORM_FIELD_DIRECTIVES,
        ...LL_REORDER,
        DurationPipe,
        FormsModule,
        LlAlert,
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

    protected readonly kinds = KINDS;
    protected readonly types: AlbumType[] = ['album', 'ep', 'single', 'compilation'];
    protected readonly known = inject(CatalogStore).vocabulary;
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
    protected readonly warnings = computed(() => findWarnings(this.album()));
    /** Who is who, as the songs say, and whether it is true */
    protected readonly aliases = computed(() => {
        const confirmed = confirmedAliases(this.album());

        return findAliases(this.album()).map((alias) => ({ alias, on: confirmed.includes(alias) }));
    });
    protected readonly mistakes = computed(() => (this.checked() ? findMistakes(this.album()) : []));
    protected readonly artists = computed(() => {
        const query = keyOf(this.album().artist);

        return this.known()
            .artists.filter((name) => keyOf(name).includes(query) && name !== this.album().artist)
            .slice(0, 20);
    });
    protected readonly common = computed(() => {
        const { songs } = this.album();

        return Object.fromEntries(KINDS.map((kind) => [kind, wordsOfAll(songs, kind)])) as Record<
            (typeof KINDS)[number],
            string[]
        >;
    });

    protected set(changes: Partial<IAlbumDraft>) {
        this.album.update((album) => ({ ...album, ...changes }));
    }

    protected confirmAlias(alias: IAlias) {
        this.set({ aliases: toggleAlias(this.album(), alias) });
    }

    protected setCommon(kind: (typeof KINDS)[number], words: string[]) {
        this.set({ songs: setWordsOfAll(this.album().songs, kind, words) });
    }

    protected setSong(key: string, changes: Partial<ISongDraft>) {
        const songs = this.album().songs.map((song) => (song.key === key ? { ...song, ...changes } : song));

        // Only a number moves it: while a name is written, everything stays where it is
        this.set({ songs: 'disc' in changes || 'track' in changes ? songs.sort(inOrder) : songs });
    }

    protected setWords(key: string, kind: (typeof KINDS)[number], words: string[]) {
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

    protected setArtists(key: string, text: string) {
        this.setSong(key, { artists: uniqueNames(text.split(';')) });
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
