import { booleanAttribute, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlIconButton } from '@litline/design/button';
import { LlCover } from '@litline/design/cover';
import { LlDialog } from '@litline/design/dialog';
import { LlGlyph } from '@litline/design/glyph';
import { LlIcon } from '@litline/design/icon';
import { LL_MENU } from '@litline/design/menu';
import { LL_TRACKS } from '@litline/design/tracks';

import { Song } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { Rest } from '@common/components/rest/rest';
import { coverUrl } from '@common/functions/cover-url.function';
import { fewAtFirst } from '@common/functions/few-at-first.function';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { DeviceStore } from '../../../device/device.store';
import { DownloadsStore } from '../../../device/downloads.store';
import { AddToList } from '../../../mine/components/add-to-list/add-to-list';
import { MineStore } from '../../../mine/mine.store';
import { PlayerStore } from '../../../player/player.store';

/** Songs that play one after the other, from the one that is pressed */
@Component({
    selector: 'app-song-list',
    imports: [...LL_MENU, ...LL_TRACKS, LlCover, LlGlyph, LlIcon, LlIconButton, Rest, RouterLink, TranslocoPipe],
    templateUrl: './song-list.html',
})
export class SongList {
    public readonly songs = input.required<Song[]>();
    /** Inside of a record there is no need to say which one, and only the ones with guests say who plays */
    public readonly albumArtist = input<string>();
    /** Its place says something: each one has its number */
    public readonly ranked = input(false, { transform: booleanAttribute });
    /** What plays, when it is more than what this list shows: the other discs */
    public readonly all = input<Song[]>();
    /** How many there are after these ones, which are asked for with `wanted` */
    public readonly missing = input(0);
    public readonly wanted = output();
    /** How to have all of them, to play them, when some are missing */
    public readonly whole = input<() => Promise<Song[]>>();

    private readonly api = inject(CommonTokens.API);
    private readonly dialog = inject(LlDialog);
    private readonly feedback = inject(FeedbackService);

    protected readonly device = inject(DeviceStore);
    protected readonly downloads = inject(DownloadsStore);
    protected readonly mine = inject(MineStore);
    protected readonly player = inject(PlayerStore);
    protected readonly session = inject(SessionStore);
    protected readonly coverUrl = coverUrl;
    protected readonly list = fewAtFirst(this.songs);
    protected readonly rest = computed(() => this.list.rest() + this.missing());

    protected artistsOf({ artists }: Song) {
        return artists.length === 1 && artists[0].id === this.albumArtist() ? [] : artists;
    }

    protected stateOf({ id }: Song) {
        return this.player.song()?.id !== id ? null : this.player.playing() ? 'playing' : 'paused';
    }

    protected addToList(song: Song) {
        this.dialog.open(AddToList, { data: [song] });
    }

    /** This one, and then the others that go with it */
    protected playSimilar(song: Song) {
        return this.feedback.attempt(async () => {
            const { songs } = await this.api.songs.similar(song.id);

            this.player.play([song, ...songs], 0, undefined, 'similar');
        });
    }

    protected toggle(song: Song) {
        if (this.player.song()?.id === song.id) {
            this.player.toggle();
        } else {
            const songs = this.all() ?? this.songs();
            const whole = this.whole();

            this.player.play(songs, songs.indexOf(song));

            if (whole) {
                void this.player.complete(whole);
            }
        }
    }

    protected more() {
        this.list.more();

        if (this.missing() && !this.list.rest()) {
            this.wanted.emit();
        }
    }
}
