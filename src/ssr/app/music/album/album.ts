import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';

import { AlbumCover } from '@common/components/album-cover/album-cover';
import { formatDuration } from '@common/functions/format-duration.function';
import { DurationPipe } from '@common/pipes/duration.pipe';
import { JoinPipe } from '@common/pipes/join.pipe';
import { SessionStore } from '@common/stores/session.store';

import { MusicStore } from '../music.store';

/** A record and its songs, in order */
@Component({
    selector: 'app-album',
    imports: [AlbumCover, DurationPipe, JoinPipe, LlButton, LlIcon, RouterLink, TranslocoPipe],
    templateUrl: './album.html',
    styleUrl: './album.scss',
})
export class AlbumPage {
    private readonly music = inject(MusicStore);

    protected readonly session = inject(SessionStore);
    protected readonly missing = computed(() => this.music.album() === 'missing');
    protected readonly album = computed(() => {
        const album = this.music.album();

        return typeof album === 'object' ? album : undefined;
    });
    protected readonly discs = computed(() => {
        const discs = new Map<number, NonNullable<ReturnType<typeof this.album>>['songs']>();

        this.album()?.songs.forEach((song) => discs.set(song.disc, [...(discs.get(song.disc) ?? []), song]));

        return [...discs].map(([number, songs]) => ({ number, songs }));
    });
    protected readonly duration = computed(() => {
        const songs = this.album()?.songs ?? [];

        // Without the one of some song, the sum would be a lie
        return songs.every(({ duration }) => duration)
            ? formatDuration(songs.reduce((sum, { duration }) => sum + duration!, 0))
            : '';
    });

    /** Whose is a song, when it is not only of whose is the record */
    protected others(artists: { id: string; name: string }[]) {
        return artists.length === 1 && artists[0].id === this.album()?.artist.id
            ? ''
            : artists.map(({ name }) => name).join(', ');
    }
}
