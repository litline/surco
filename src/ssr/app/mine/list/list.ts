import { Component, computed, inject, linkedSignal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

import { LlButton, LlIconButton } from '@litline/design/button';
import { LlDialog } from '@litline/design/dialog';
import { LlGlyph } from '@litline/design/glyph';
import { LlIcon } from '@litline/design/icon';
import { LL_MENU } from '@litline/design/menu';
import { LL_REORDER, LlReorderEvent } from '@litline/design/reorder';
import { LL_TRACKS } from '@litline/design/tracks';

import { Song } from '@package';

import { AlbumCover } from '@common/components/album-cover/album-cover';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { DownloadButton } from '../../device/components/download-button/download-button';
import { Nothing } from '../../music/components/nothing/nothing';
import { PlayButtons } from '../../music/components/play-buttons/play-buttons';
import { SongList } from '../../music/components/song-list/song-list';
import { MusicStore } from '../../music/music.store';

import { ListDialog } from '../components/list-dialog/list-dialog';
import { FAVORITES } from '../favorites.const';
import { isHabit } from '../habits.const';
import { MineStore } from '../mine.store';

/** The favourites, a list with the songs that were put in it, or one that fills by itself */
@Component({
    selector: 'app-list',
    imports: [
        ...LL_MENU,
        ...LL_REORDER,
        ...LL_TRACKS,
        AlbumCover,
        DownloadButton,
        LlButton,
        LlGlyph,
        LlIcon,
        LlIconButton,
        Nothing,
        PlayButtons,
        RouterLink,
        SongList,
        TranslocoPipe,
    ],
    templateUrl: './list.html',
    styleUrl: './list.scss',
})
export class ListPage {
    private readonly dialog = inject(LlDialog);
    private readonly feedback = inject(FeedbackService);
    private readonly mine = inject(MineStore);
    private readonly music = inject(MusicStore);
    private readonly router = inject(Router);
    private readonly transloco = inject(TranslocoService);

    protected readonly session = inject(SessionStore);
    protected readonly problem = this.music.list.problem;
    /** Another list begins as usual */
    protected readonly ordering = linkedSignal({ source: () => this.music.list.data()?.id, computation: () => false });

    /** As it arrived, with the changes that are made here */
    private readonly own = linkedSignal(() => this.music.list.data()?.songs ?? []);
    protected readonly list = computed(() => {
        const list = this.music.list.data();
        const songs = this.own();

        if (!list) {
            return undefined;
        }

        // The one that is taken away goes at once
        if (list.id === FAVORITES) {
            const liked = songs.filter(({ id }) => this.mine.isFavorite(id));

            return { ...list, name: this.transloco.translate<string>('mine.favorites'), songs: liked };
        }

        if (isHabit(list.id)) {
            return { ...list, name: this.transloco.translate<string>(`mine.habits.${list.id}`), songs };
        }

        return { ...list, name: this.mine.find(list.id)?.name ?? list.name, songs };
    });
    protected readonly isFavorites = computed(() => this.list()?.id === FAVORITES);

    /** It comes from what this person listens to: there is nothing to change */
    protected readonly habit = computed(() => {
        const id = this.list()?.id;

        return id && isHabit(id) ? id : undefined;
    });

    protected artistsOf({ artists }: Song) {
        return artists.map(({ name }) => name).join(', ');
    }

    protected edit() {
        const list = this.mine.find(this.list()!.id);

        if (!list) {
            return;
        }

        this.dialog.open<string>(ListDialog, { data: { list } }).closed.subscribe((id) => {
            // Another order is another list
            if (id && list.filter) {
                void this.music.list.load(id);
            }
        });
    }

    protected async delete() {
        const { id, name } = this.list()!;

        if ((await this.feedback.confirm('mine.delete', { name })) && (await this.mine.delete(id))) {
            await this.router.navigateByUrl('/mine');
        }
    }

    protected move({ from, to }: LlReorderEvent) {
        const songs = [...this.own()];

        songs.splice(to, 0, ...songs.splice(from, 1));

        return this.change(songs, (id) => this.mine.sort(id, songs));
    }

    protected remove(song: Song) {
        return this.change(
            this.own().filter(({ id }) => id !== song.id),
            (id) => this.mine.remove(id, song.id),
        );
    }

    /** It is seen at once, and goes back when it can not be */
    private async change(songs: Song[], write: (id: string) => Promise<boolean>) {
        const before = this.own();

        this.own.set(songs);

        if (!(await write(this.list()!.id))) {
            this.own.set(before);
        }
    }
}
