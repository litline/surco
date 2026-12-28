import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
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

import { SongFilter, SongOrder } from '@package';

import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { keyOf } from '../../../../music/key-of.function';
import { toFilter } from '../../../../music/to-filter.function';
import { IViewDialogData, ViewDialog } from '../../catalog/components/view-dialog/view-dialog';
import { ViewsStore } from '../../catalog/stores/views.store';
import { ListDialog } from '../../mine/components/list-dialog/list-dialog';
import { MineStore } from '../../mine/mine.store';
import { Nothing } from '../components/nothing/nothing';
import { PlayButtons } from '../components/play-buttons/play-buttons';
import { SongList } from '../components/song-list/song-list';
import { MusicStore } from '../music.store';
import { ORDERS, RANKINGS } from '../orders.const';

const KINDS = ['types', 'decades', 'genres', 'moods', 'tags', 'without'] as const;
/** Of each kind, until somebody asks for more */
const FEW = 16;
const SUGGESTED = 20;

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
        SongList,
        TranslocoPipe,
    ],
    templateUrl: './explore.html',
    styleUrl: './explore.scss',
})
export class Explore {
    private readonly dialog = inject(LlDialog);
    private readonly feedback = inject(FeedbackService);
    private readonly mine = inject(MineStore);
    private readonly music = inject(MusicStore);
    private readonly router = inject(Router);
    private readonly views = inject(ViewsStore);
    private readonly address = toSignal(inject(ActivatedRoute).queryParams, { requireSync: true });

    protected readonly session = inject(SessionStore);
    protected readonly orders = ORDERS;
    protected readonly found = this.music.songs.data;
    protected readonly problem = this.music.songs.problem;
    protected readonly working = signal(false);
    protected readonly query = signal('');
    private readonly open = signal<ReadonlySet<Kind>>(new Set());

    protected readonly filter = computed(() => toFilter(this.address()));
    protected readonly order = computed(() => (this.address()['order'] as SongOrder | undefined) ?? 'published');
    protected readonly chosen = computed(() => Object.keys(this.filter()).length > 0);
    /** It has something to say without choosing anything */
    protected readonly ranked = computed(() => RANKINGS.includes(this.order()));
    /** The one of the first screen whose songs are being chosen again */
    protected readonly view = computed(() => this.address()['view'] as string | undefined);

    /** The list of this person whose songs are being chosen again */
    protected readonly list = computed(() => this.address()['list'] as string | undefined);

    protected readonly artists = computed(() => {
        const known = this.music.filters.data()?.artists ?? [];

        return (this.filter().artists ?? []).map((id) => known.find((one) => one.id === id) ?? { id, name: '…' });
    });
    /** With what other names they sign */
    protected readonly others = computed(() => this.artists().flatMap(({ also = [] }) => also));
    protected readonly suggested = computed(() => {
        const chosen = this.filter().artists ?? [];

        return (this.music.filters.data()?.artists ?? [])
            .filter(
                ({ id, name, names = [], also = [] }) =>
                    !chosen.includes(id) &&
                    [name, ...names, ...also].some((one) => keyOf(one).includes(keyOf(this.query()))),
            )
            .slice(0, SUGGESTED);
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

    protected toggle(kind: Kind, word: number | string) {
        const chosen: (number | string)[] = this.filter()[kind] ?? [];

        this.go({
            [kind]: chosen.includes(word) ? chosen.filter((one) => one !== word) : [...chosen, word],
        });
    }

    protected addArtist(id: string) {
        this.query.set('');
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
        return this.router.navigate(['/explore'], { queryParams, replaceUrl: true });
    }
}
