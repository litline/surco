import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';

import { AlbumCover } from '@common/components/album-cover/album-cover';
import { SessionStore } from '@common/stores/session.store';

import { DownloadButton } from '../../device/components/download-button/download-button';

import { Nothing } from '../components/nothing/nothing';
import { PlayButtons } from '../components/play-buttons/play-buttons';
import { SongList } from '../components/song-list/song-list';
import { MusicStore } from '../music.store';

/** The songs that a curator chose with a filter */
@Component({
    selector: 'app-view',
    imports: [AlbumCover, DownloadButton, LlButton, LlIcon, Nothing, PlayButtons, RouterLink, SongList, TranslocoPipe],
    template: `
        <main class="surco-main">
            @if (view(); as view) {
                <header class="surco-head">
                    <app-album-cover [coverId]="view.coverId" [name]="view.name" />
                    <div>
                        <h1 class="ll-headline-lg">{{ view.name }}</h1>
                        @if (view.text) {
                            <p class="ll-body-md">{{ view.text }}</p>
                        }
                        <p class="ll-body-sm surco-muted ll-tabular">
                            {{ (view.tracks === 1 ? 'albums.song' : 'albums.songs') | transloco: { count: view.tracks } }}
                        </p>
                    </div>
                    <app-play-buttons [songs]="view.songs">
                        <app-download-button [what]="{ kind: 'view', detail: view }" />
                        @if (session.curates()) {
                            <a ll-button="text" routerLink="/catalog/views">
                                <ll-icon>edit</ll-icon> {{ 'edit' | transloco }}
                            </a>
                        }
                    </app-play-buttons>
                </header>
                <app-song-list class="songs" [songs]="view.songs" />
                @if (!view.songs.length) {
                    <p class="surco-empty ll-body-md surco-muted">{{ 'explore.unheard' | transloco }}</p>
                }
                @if (view.more) {
                    <p class="ll-body-sm surco-muted">{{ 'explore.more' | transloco: { count: view.songs.length } }}</p>
                }
            } @else {
                <app-nothing [problem]="problem()" />
            }
        </main>
    `,
    styles: `
        .songs {
            display: block;
            margin-block: var(--ll-space-lg);
        }
    `,
})
export class ViewPage {
    private readonly music = inject(MusicStore);

    protected readonly session = inject(SessionStore);
    protected readonly view = this.music.view.data;
    protected readonly problem = this.music.view.problem;
}
