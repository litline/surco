import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlCoverTile } from '@litline/design/cover';

import { Rest } from '@common/components/rest/rest';
import { coverUrl } from '@common/functions/cover-url.function';
import { fewAtFirst } from '@common/functions/few-at-first.function';

import { PlayerStore } from '../../player/player.store';
import { Nothing } from '../components/nothing/nothing';
import { MusicStore } from '../music.store';

/** Every record, the last ones first */
@Component({
    selector: 'app-albums',
    imports: [LlCoverTile, Nothing, Rest, RouterLink, TranslocoPipe],
    templateUrl: './albums.html',
})
export class Albums {
    private readonly music = inject(MusicStore);

    protected readonly coverUrl = coverUrl;
    protected readonly player = inject(PlayerStore);
    protected readonly albums = this.music.albums.data;
    protected readonly list = fewAtFirst(this.albums);
    protected readonly problem = this.music.albums.problem;
}
