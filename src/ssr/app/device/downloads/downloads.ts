import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton, LlIconButton } from '@litline/design/button';
import { LlOption } from '@litline/design/core';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlGlyph } from '@litline/design/glyph';
import { LlIcon } from '@litline/design/icon';
import { LlSelect } from '@litline/design/select';

import { AlbumCover } from '@common/components/album-cover/album-cover';
import { BytesPipe } from '@common/pipes/bytes.pipe';
import { JoinPipe } from '@common/pipes/join.pipe';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { PlayButtons } from '../../music/components/play-buttons/play-buttons';
import { SongList } from '../../music/components/song-list/song-list';

import { DeviceStore } from '../device.store';
import { DownloadsStore } from '../downloads.store';

const MB = 1_000_000;
/** For what is listened to. A record in FLAC is between 200 and 400 MB */
const LIMITS = [0, 500 * MB, 1000 * MB, 2000 * MB, 5000 * MB];
/** Of what was listened to */
const SHOWN = 50;

/** What plays without network in this device, and how much it takes */
@Component({
    selector: 'app-downloads',
    imports: [
        ...LL_FORM_FIELD_DIRECTIVES,
        AlbumCover,
        BytesPipe,
        JoinPipe,
        LlAlert,
        LlButton,
        LlGlyph,
        LlIcon,
        LlIconButton,
        LlOption,
        LlSelect,
        PlayButtons,
        RouterLink,
        SongList,
        TranslocoPipe,
    ],
    templateUrl: './downloads.html',
    styleUrl: './downloads.scss',
})
export class DownloadsPage {
    private readonly feedback = inject(FeedbackService);

    protected readonly device = inject(DeviceStore);
    protected readonly downloads = inject(DownloadsStore);
    protected readonly session = inject(SessionStore);
    protected readonly limits = LIMITS;

    /** Records and views */
    protected readonly rows = computed(() =>
        this.device.collections().flatMap((one) =>
            one.kind === 'song'
                ? []
                : [
                      {
                          id: one.id,
                          coverId: one.detail.coverId,
                          link: [one.kind === 'album' ? '/albums' : '/views', one.detail.id],
                          name: one.kind === 'album' ? one.detail.title : one.detail.name,
                          line: one.kind === 'album' ? one.detail.artist.name : '',
                          progress: this.downloads.progressOf(one),
                      },
                  ],
        ),
    );
    protected readonly songs = computed(() =>
        this.device.collections().flatMap((one) => (one.kind === 'song' ? [one.detail] : [])),
    );
    /** All that was asked for and is here, to play it at once */
    protected readonly here = computed(() =>
        [...this.device.wanted().values()].filter(({ id }) => this.device.has(id)),
    );
    protected readonly heard = computed(() =>
        this.device
            .cached()
            .slice(0, SHOWN)
            .map(({ song }) => song),
    );

    protected async erase() {
        if (await this.feedback.confirm('downloads.erase')) {
            await this.device.leaveAll();
        }
    }
}
