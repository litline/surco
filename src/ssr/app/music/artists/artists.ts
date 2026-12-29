import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlCoverTile } from '@litline/design/cover';

import { Rest } from '@common/components/rest/rest';
import { coverUrl } from '@common/functions/cover-url.function';
import { JoinPipe } from '@common/pipes/join.pipe';

import { ArtistShelf } from '../components/artist-shelf/artist-shelf';
import { Nothing } from '../components/nothing/nothing';
import { ARTISTS_PAGE, MusicStore } from '../music.store';

const ROWS = ['yours', 'rising', 'popular', 'fresh'] as const;

/** Some to begin with and, under them, everybody who plays something, also the guests in the records of others */
@Component({
    selector: 'app-artists',
    imports: [ArtistShelf, JoinPipe, LlCoverTile, Nothing, Rest, RouterLink, TranslocoPipe],
    templateUrl: './artists.html',
    styleUrl: './artists.scss',
})
export class Artists {
    protected readonly music = inject(MusicStore);

    protected readonly coverUrl = coverUrl;
    protected readonly page = ARTISTS_PAGE;
    /** Everybody can be there without the rows */
    protected readonly rows = computed(() => {
        const found = this.music.highlights.data();

        return ROWS.map((kind) => ({ kind, artists: found?.[kind] ?? [] })).filter(({ artists }) => artists.length);
    });
    protected readonly loaded = this.music.artists.data;
    protected readonly list = this.music.everyArtist;
    protected readonly problem = this.music.artists.problem;
}
