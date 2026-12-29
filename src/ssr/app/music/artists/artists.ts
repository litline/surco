import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlCoverTile } from '@litline/design/cover';

import { JoinPipe } from '@common/pipes/join.pipe';
import { Rest } from '@common/components/rest/rest';
import { coverUrl } from '@common/functions/cover-url.function';
import { fewAtFirst } from '@common/functions/few-at-first.function';

import { Nothing } from '../components/nothing/nothing';
import { MusicStore } from '../music.store';

/** Everybody who plays something, also the guests in the records of others */
@Component({
    selector: 'app-artists',
    imports: [JoinPipe, LlCoverTile, Nothing, Rest, RouterLink, TranslocoPipe],
    template: `
        <main class="surco-main">
            <header class="surco-header">
                <h1 class="ll-headline-lg">{{ 'artists.title' | transloco }}</h1>
            </header>
            @if (artists(); as artists) {
                <ul class="surco-tiles">
                    @for (artist of list.shown(); track artist.id) {
                        <li>
                            <a
                                ll-cover-tile
                                shape="round"
                                [name]="artist.name"
                                [line]="[artist.detail, (artist.tracks === 1 ? 'albums.song' : 'albums.songs') | transloco: { count: artist.tracks }] | join"
                                [src]="coverUrl(artist.photoId)"
                                [routerLink]="['/artists', artist.id]"
                            ></a>
                        </li>
                    }
                    @if (list.rest(); as rest) {
                        <li [appRest]="rest" (reached)="list.more()"></li>
                    }
                </ul>
                @if (!artists.length) {
                    <p class="surco-empty ll-body-md surco-muted">{{ 'artists.none' | transloco }}</p>
                }
            } @else {
                <app-nothing [problem]="problem()" />
            }
        </main>
    `,
})
export class Artists {
    private readonly music = inject(MusicStore);

    protected readonly coverUrl = coverUrl;
    protected readonly artists = this.music.artists.data;
    protected readonly list = fewAtFirst(this.artists);
    protected readonly problem = this.music.artists.problem;
}
