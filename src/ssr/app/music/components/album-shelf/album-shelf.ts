import { booleanAttribute, Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { LlCoverTile } from '@litline/design/cover';
import { LlShelf, LlShelfAside } from '@litline/design/shelf';

import { Album } from '@package';

import { coverUrl } from '@common/functions/cover-url.function';

import { PlayerStore } from '../../../player/player.store';

/** Some records in a row, with a link to all of them when there are more */
@Component({
    selector: 'app-album-shelf',
    imports: [LlCoverTile, LlShelf, LlShelfAside, RouterLink],
    template: `
        <ll-shelf [label]="label()">
            @if (more(); as more) {
                <a llShelfAside [routerLink]="more.link">{{ more.text }}</a>
            }
            @for (album of albums(); track album.id) {
                <a
                    ll-cover-tile
                    [name]="album.title"
                    [line]="byYear() ? (album.released?.slice(0, 4) ?? '') : album.artist.name"
                    [src]="coverUrl(album.coverId)"
                    [active]="player.playing() && player.song()?.album?.id === album.id"
                    [routerLink]="['/albums', album.id]"
                ></a>
            }
        </ll-shelf>
    `,
})
export class AlbumShelf {
    public readonly label = input.required<string>();
    public readonly albums = input.required<Album[]>();
    /** In the screen of an artist, whose they are is already known */
    public readonly byYear = input(false, { transform: booleanAttribute });
    public readonly more = input<{ link: string; text: string }>();

    protected readonly player = inject(PlayerStore);
    protected readonly coverUrl = coverUrl;
}
