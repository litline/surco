import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LlCover } from '@litline/design/cover';
import { LlGlyph } from '@litline/design/glyph';
import { LlIcon } from '@litline/design/icon';

import { CommonTokens } from '@common/common.tokens';
import { coverUrl } from '@common/functions/cover-url.function';
import { JoinPipe } from '@common/pipes/join.pipe';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { imageError, pickImage } from '../../catalog/functions/pick-image.function';
import { PlayerStore } from '../../player/player.store';
import { AlbumShelf } from '../components/album-shelf/album-shelf';
import { Nothing } from '../components/nothing/nothing';
import { MusicStore } from '../music.store';

/** The records of an artist, the ones of others where it plays, and with whom */
@Component({
    selector: 'app-artist',
    imports: [AlbumShelf, JoinPipe, LlButton, LlCover, LlGlyph, LlIcon, Nothing, RouterLink, TranslocoPipe],
    templateUrl: './artist.html',
    styleUrl: './artist.scss',
})
export class ArtistPage {
    private readonly api = inject(CommonTokens.API);
    private readonly feedback = inject(FeedbackService);
    private readonly music = inject(MusicStore);
    private readonly player = inject(PlayerStore);

    protected readonly coverUrl = coverUrl;
    protected readonly session = inject(SessionStore);
    protected readonly working = signal(false);
    protected readonly artist = this.music.artist.data;
    protected readonly problem = this.music.artist.problem;
    /** With nobody else, there is no one to cross */
    protected readonly companions = computed(() => this.artist()?.with.slice(0, 12) ?? []);

    /** Everything where it plays, also in the records of others */
    protected play(id: string) {
        return this.work(async () => {
            const { songs } = await this.api.songs.list({ artists: [id] }, 'released');

            this.player.play(songs);
        });
    }

    protected async changePhoto(id: string) {
        await this.work(async () => {
            const photo = await pickImage();

            if (photo) {
                await this.api.catalog.setPhoto(id, photo);
                await this.music.artist.load(id);
            }
        });
    }

    private async work(work: () => Promise<void>) {
        this.working.set(true);
        await this.feedback.attempt(work, imageError);
        this.working.set(false);
    }
}
