import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton, LlIconButton } from '@litline/design/button';
import { LlDialog } from '@litline/design/dialog';
import { LlGlyph } from '@litline/design/glyph';
import { LlIcon } from '@litline/design/icon';
import { LL_MENU } from '@litline/design/menu';
import { LL_REORDER, LlReorderEvent } from '@litline/design/reorder';

import { CatalogView, ViewCreate } from '@package';

import { AlbumCover } from '@common/components/album-cover/album-cover';
import { FeedbackService } from '@common/services/feedback.service';

import { RANKINGS } from '../../music/orders.const';
import { IViewDialogData, ViewDialog } from '../components/view-dialog/view-dialog';
import { imageError, pickImage } from '../functions/pick-image.function';
import { ViewsStore } from '../stores/views.store';

/** Of all the music. The same ones with a filter are made in the screen where everybody explores */
const READY = [
    { order: 'month', limit: 50 },
    { order: 'popular', limit: 50 },
    { order: 'rising', limit: 25 },
    { order: 'favorites', limit: 50 },
] satisfies Partial<ViewCreate>[];

/** The rows of the first screen, in their order. Their songs are chosen in the screen where everybody explores */
@Component({
    selector: 'app-views',
    imports: [
        ...LL_MENU,
        ...LL_REORDER,
        AlbumCover,
        LlAlert,
        LlButton,
        LlGlyph,
        LlIcon,
        LlIconButton,
        RouterLink,
        TranslocoPipe,
    ],
    templateUrl: './views.html',
    styleUrl: './views.scss',
})
export class ViewsPage {
    private readonly dialog = inject(LlDialog);
    private readonly feedback = inject(FeedbackService);
    private readonly store = inject(ViewsStore);
    private readonly transloco = inject(TranslocoService);

    protected readonly views = this.store.views;
    protected readonly working = signal(false);
    /** The rankings that are not there yet */
    protected readonly ready = computed(() =>
        READY.filter(
            ({ order }) => !this.views()?.some((view) => view.order === order && !Object.keys(view.filter).length),
        ),
    );

    /** What it asks for. The artists are only known by their id */
    protected lineOf({ tracks: count, filter, order, text }: CatalogView) {
        const say = (key: string, params = {}) => this.transloco.translate<string>(key, params);

        return [
            say(count === 1 ? 'albums.song' : 'albums.songs', { count }),
            ...(filter.types ?? []).map((type) => say(`types.${type}`)),
            ...(filter.decades ?? []).map((year) => say('explore.decade', { year })),
            ...(filter.genres ?? []),
            ...(filter.moods ?? []),
            ...(filter.tags ?? []),
            RANKINGS.includes(order) && say(`explore.orders.${order}`),
            text,
        ]
            .filter(Boolean)
            .join(' · ');
    }

    /** Where its songs are chosen again */
    protected toAddress({ id, filter, order }: CatalogView) {
        return { ...filter, order, view: id };
    }

    protected async add({ order, limit }: (typeof READY)[number]) {
        const say = (key: string) => this.transloco.translate<string>(`views.ready.${order}${key}`);

        this.working.set(true);
        await this.feedback.attempt(
            () => this.store.create({ name: say(''), text: say('Text'), filter: {}, order, limit }),
            (error) => ((error as { code?: string }).code === 'VIEW_EXISTS' ? 'views.exists' : 'error'),
        );
        this.working.set(false);
    }

    protected edit(view: CatalogView) {
        this.dialog.open(ViewDialog, { data: { view } satisfies IViewDialogData });
    }

    protected move({ from, to }: LlReorderEvent) {
        return this.feedback.attempt(() => this.store.move(from, to));
    }

    protected changeCover({ id }: CatalogView) {
        return this.feedback.attempt(async () => {
            const cover = await pickImage();

            if (cover) {
                await this.store.setCover(id, cover);
            }
        }, imageError);
    }

    protected async delete({ id, name }: CatalogView) {
        if (await this.feedback.confirm('views.delete', { name })) {
            await this.feedback.attempt(() => this.store.delete(id));
        }
    }
}
