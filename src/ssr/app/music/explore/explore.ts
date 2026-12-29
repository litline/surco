import { Component, computed, DestroyRef, inject, linkedSignal, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Params, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { TranslocoPipe } from '@jsverse/transloco';

import { LL_AUTOCOMPLETE } from '@litline/design/autocomplete';
import { LlButton } from '@litline/design/button';
import { LlOption } from '@litline/design/core';
import { LlDialog } from '@litline/design/dialog';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlGlyph } from '@litline/design/glyph';
import { LlInput } from '@litline/design/input';
import { LlSelect } from '@litline/design/select';
import { LlTag, LlTagSet } from '@litline/design/tag';

import { Filters, Song, SongFilter, SongOrder, Songs } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { keyOf } from '../../../../music/key-of.function';
import { labelOf } from '../../../../music/label-of.function';
import { toFilter } from '../../../../music/to-filter.function';
import { IViewDialogData, ViewDialog } from '../../catalog/components/view-dialog/view-dialog';
import { ViewsStore } from '../../catalog/stores/views.store';
import { ListDialog } from '../../mine/components/list-dialog/list-dialog';
import { MineStore } from '../../mine/mine.store';
import { Nothing } from '../components/nothing/nothing';
import { PlayButtons } from '../components/play-buttons/play-buttons';
import { SongList } from '../components/song-list/song-list';
import { MusicStore, SONGS_PAGE } from '../music.store';
import { ORDERS, RANKINGS } from '../orders.const';

const KINDS = ['types', 'decades', 'genres', 'moods', 'tags', 'without'] as const;
/** Of each kind, until somebody asks for more */
const FEW = 16;
/** ms without writing */
const DELAY = 200;

type Kind = (typeof KINDS)[number];

/**
 * Songs by what is written on them. Of each kind, one of the chosen words is enough, and every kind has to be met. With
 * several artists, only what they play together. What is chosen is in the address, so it can be kept or sent
 */
@Component({
    selector: 'app-explore',
    imports: [
        ...LL_AUTOCOMPLETE,
        ...LL_FORM_FIELD_DIRECTIVES,
        LlButton,
        LlGlyph,
        LlInput,
        LlOption,
        LlSelect,
        LlTag,
        LlTagSet,
        Nothing,
        PlayButtons,
        RouterLink,
        SongList,
        TranslocoPipe,
    ],
    templateUrl: './explore.html',
    styleUrl: './explore.scss',
})
export class Explore {
    private readonly api = inject(CommonTokens.API);
    private readonly dialog = inject(LlDialog);
    private readonly feedback = inject(FeedbackService);
    private readonly mine = inject(MineStore);
    private readonly music = inject(MusicStore);
    private readonly router = inject(Router);
    private readonly views = inject(ViewsStore);
    private readonly arrived = toSignal(inject(ActivatedRoute).queryParams, { requireSync: true });
    /** Where it is going, before its songs arrive: what is pressed answers at once, and the next word adds to it */
    private readonly going = computed(() => {
        const url = this.router.currentNavigation()?.extractedUrl;

        return url && this.router.serializeUrl(url).split('?')[0] === '/explore/songs' ? url.queryParams : undefined;
    });
    private readonly address = computed<Params>(() => this.going() ?? this.arrived());

    protected readonly session = inject(SessionStore);
    protected readonly orders = ORDERS;
    protected readonly found = this.music.songs.data;
    protected readonly problem = this.music.songs.problem;
    protected readonly working = signal(false);
    protected readonly waiting = computed(() => !!this.going());
    protected readonly query = signal('');
    private readonly picked = signal<Filters['artists']>([]);
    /** The songs whose next ones are on their way */
    private asking?: Songs;
    private writing?: ReturnType<typeof setTimeout>;
    private readonly open = signal<ReadonlySet<Kind>>(new Set());

    /** The first ones, and the ones that were asked for after them. `next` is the place where the others begin */
    private readonly pages = linkedSignal<{ songs: Song[]; next: number }>(() => ({
        songs: this.found()?.songs ?? [],
        next: SONGS_PAGE,
    }));
    protected readonly songs = computed(() => this.pages().songs);
    protected readonly total = computed(() => this.found()?.total ?? this.songs().length);
    protected readonly missing = computed(() => Math.max(0, (this.found()?.total ?? 0) - this.pages().next));

    protected readonly filter = computed(() => toFilter(this.address()));
    protected readonly order = computed(() => (this.address()['order'] as SongOrder | undefined) ?? 'published');
    protected readonly chosen = computed(() => Object.keys(this.filter()).length > 0);
    /** It has something to say without choosing anything */
    protected readonly ranked = computed(() => RANKINGS.includes(this.order()));
    /** The one of the first screen whose songs are being chosen again */
    protected readonly view = computed(() => this.address()['view'] as string | undefined);

    /** The list of this person whose songs are being chosen again */
    protected readonly list = computed(() => this.address()['list'] as string | undefined);

    protected readonly labelOf = labelOf;
    protected readonly artists = computed(() => {
        const known = [...(this.music.chosen.data() ?? []), ...this.picked()];

        return (this.filter().artists ?? []).map((id) => known.find((one) => one.id === id) ?? { id, name: '…' });
    });
    /** With what other names they sign */
    protected readonly others = computed(() => this.artists().flatMap(({ also = [] }) => also));
    protected readonly suggested = computed(() => {
        const chosen = this.filter().artists ?? [];

        // The ones of the last letter arrive a moment later
        return (this.music.suggested.data() ?? []).filter(
            ({ id, name, names = [], also = [] }) =>
                !chosen.includes(id) &&
                [name, ...names, ...also].some((one) => keyOf(one).includes(keyOf(this.query()))),
        );
    });
    protected readonly kinds = computed(() => {
        const known = this.music.filters.data();
        const filter = this.filter();

        return KINDS.map((kind) => {
            const words: (number | string)[] = known?.[kind === 'without' ? 'tags' : kind] ?? [];
            const chosen: (number | string)[] = filter[kind] ?? [];
            const short = words.length > FEW && !this.open().has(kind);

            return {
                kind,
                hidden: short ? words.length - FEW : 0,
                // What is chosen is always there, to take it away
                words: words
                    .filter((word, index) => !short || index < FEW || chosen.includes(word))
                    .map((word) => ({ word, on: chosen.includes(word) })),
            };
        }).filter(({ words }) => words.length);
    });

    /** All of them, for who plays them */
    protected readonly whole = async () => {
        const { found, filter, order } = this.shown();
        // Without an answer, the ones that are here are enough
        const { songs } = await this.api.songs.list(filter, order).catch(() => ({ songs: [] }));

        if (songs.length && found === this.found()) {
            this.pages.set({ songs, next: this.total() });
        }

        return songs;
    };

    constructor() {
        inject(DestroyRef).onDestroy(() => clearTimeout(this.writing));
    }

    /** The next ones, when the end of the list is near */
    protected async more() {
        const { found, filter, order } = this.shown();
        const { next } = this.pages();

        if (this.waiting() || this.asking === found) {
            return;
        }

        this.asking = found;
        const page = await this.api.songs
            .list(filter, order, { limit: SONGS_PAGE, offset: next })
            .catch(() => undefined);

        if (this.asking === found) {
            this.asking = undefined;
        }

        // Something else was chosen meanwhile, or all of them arrived to be played
        if (page && found === this.found() && next === this.pages().next) {
            this.pages.update(({ songs }) => {
                // What is published meanwhile moves the others
                const known = new Set(songs.map(({ id }) => id));

                return { songs: [...songs, ...page.songs.filter(({ id }) => !known.has(id))], next: next + SONGS_PAGE };
            });
        }
    }

    /** What is looked for in the artists. The first time, any of them */
    protected write(text: string, delay = DELAY) {
        this.query.set(text);
        clearTimeout(this.writing);
        this.writing = setTimeout(() => void this.music.suggested.load(text.trim()), delay);
    }

    protected toggle(kind: Kind, word: number | string) {
        const chosen: (number | string)[] = this.filter()[kind] ?? [];

        this.go({
            [kind]: chosen.includes(word) ? chosen.filter((one) => one !== word) : [...chosen, word],
        });
    }

    protected addArtist(id: string) {
        this.picked.set([...this.artists(), ...this.suggested().filter((one) => one.id === id)]);
        this.write('');
        this.go({ artists: [...(this.filter().artists ?? []), id] });
    }

    protected removeArtist(id: string) {
        this.go({ artists: this.filter().artists?.filter((one) => one !== id) });
    }

    protected toggleNames() {
        this.go({ everyName: this.filter().everyName ? undefined : true });
    }

    protected showAll(kind: Kind) {
        this.open.update((open) => new Set([...open, kind]));
    }

    protected sort(order: SongOrder) {
        this.go({}, order);
    }

    protected clear() {
        void this.navigate({ view: this.view(), list: this.list() });
    }

    /** As a row of the first screen, which will fill by itself */
    protected async save() {
        const id = this.view();

        if (!id) {
            const data: IViewDialogData = { filter: this.filter(), order: this.order() };

            await firstValueFrom(this.dialog.open<boolean>(ViewDialog, { data }).closed, { defaultValue: undefined }).then(
                (saved) => saved && this.router.navigateByUrl('/catalog/views'),
            );
            return;
        }

        this.working.set(true);
        const saved = await this.feedback.attempt(() =>
            this.views.update(id, { filter: this.filter(), order: this.order() }),
        );
        this.working.set(false);

        if (saved) {
            await this.router.navigateByUrl('/catalog/views');
        }
    }

    /** As a list of this person, which will fill by itself */
    protected async saveList() {
        const written = { filter: this.filter(), order: this.order() };
        let id = this.list();

        this.working.set(true);

        if (!id) {
            const { closed } = this.dialog.open<string>(ListDialog, { data: written });

            id = await firstValueFrom(closed, { defaultValue: undefined });
        } else if (!(await this.mine.update(id, written))) {
            id = undefined;
        }

        this.working.set(false);

        if (id) {
            await this.router.navigate(['/mine', id]);
        }
    }

    /** What the songs that are seen were asked for with, which may not be what has just been pressed */
    private shown() {
        const address = this.arrived();

        return {
            found: this.found(),
            filter: toFilter(address),
            order: address['order'] as SongOrder | undefined,
        };
    }

    private go(changes: Partial<SongFilter>, order = this.order()) {
        void this.navigate({
            ...this.filter(),
            ...changes,
            order: order === 'published' ? undefined : order,
            view: this.view(),
            list: this.list(),
        });
    }

    /** Each word is not another screen to go back to */
    private navigate(queryParams: object) {
        return this.router.navigate(['/explore/songs'], { queryParams, replaceUrl: true });
    }
}
