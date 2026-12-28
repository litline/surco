import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LlDialog } from '@litline/design/dialog';
import { LlGlyph } from '@litline/design/glyph';
import { LlIcon } from '@litline/design/icon';

import { Song } from '@package';

import { AlbumCover } from '@common/components/album-cover/album-cover';
import { formatDuration } from '@common/functions/format-duration.function';
import { JoinPipe } from '@common/pipes/join.pipe';
import { SessionStore } from '@common/stores/session.store';

import { DownloadButton } from '../../device/components/download-button/download-button';

import { AddToList } from '../../mine/components/add-to-list/add-to-list';

import { Nothing } from '../components/nothing/nothing';
import { PlayButtons } from '../components/play-buttons/play-buttons';
import { SongList } from '../components/song-list/song-list';
import { withAlbum } from '../functions/with-album.function';
import { MusicStore } from '../music.store';

/** A record and its songs, in order */
@Component({
    selector: 'app-album',
    imports: [
        AlbumCover,
        DownloadButton,
        JoinPipe,
        LlButton,
        LlGlyph,
        LlIcon,
        Nothing,
        PlayButtons,
        RouterLink,
        SongList,
        TranslocoPipe,
    ],
    templateUrl: './album.html',
    styleUrl: './album.scss',
})
export class AlbumPage {
    private readonly dialog = inject(LlDialog);
    private readonly music = inject(MusicStore);

    protected readonly session = inject(SessionStore);
    protected readonly problem = this.music.album.problem;
    protected readonly album = this.music.album.data;
    protected readonly songs = computed<Song[]>(() => {
        const album = this.album();

        return album ? withAlbum(album) : [];
    });
    protected readonly discs = computed(() => {
        const discs = new Map<number, Song[]>();

        this.songs().forEach((song) => discs.set(song.disc, [...(discs.get(song.disc) ?? []), song]));

        return [...discs].map(([number, songs]) => ({ number, songs }));
    });
    protected readonly duration = computed(() => {
        const songs = this.songs();

        // Without the one of some song, the sum would be a lie
        return songs.every(({ duration }) => duration)
            ? formatDuration(songs.reduce((sum, { duration }) => sum + duration!, 0))
            : '';
    });

    protected addToList() {
        this.dialog.open(AddToList, { data: this.songs() });
    }
}
