import { booleanAttribute, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlCoverTile } from '@litline/design/cover';
import { LlShelf } from '@litline/design/shelf';

import { ArtistSummary } from '@package';

import { coverUrl } from '@common/functions/cover-url.function';
import { JoinPipe } from '@common/pipes/join.pipe';

/** Some artists in a row. What is inside goes next to its name */
@Component({
    selector: 'app-artist-shelf',
    imports: [JoinPipe, LlCoverTile, LlShelf, RouterLink, TranslocoPipe],
    template: `
        <ll-shelf [label]="label()">
            <ng-content select="[llShelfAside]" ngProjectAs="[llShelfAside]" />
            @for (artist of artists(); track artist.id) {
                <a
                    ll-cover-tile
                    shape="round"
                    [name]="artist.name"
                    [line]="
                        counted()
                            ? ([artist.detail, (artist.tracks === 1 ? 'albums.song' : 'albums.songs') | transloco: { count: artist.tracks }] | join)
                            : (artist.detail ?? '')
                    "
                    [src]="coverUrl(artist.photoId)"
                    [routerLink]="['/artists', artist.id]"
                ></a>
            }
        </ll-shelf>
    `,
})
export class ArtistShelf {
    public readonly label = input.required<string>();
    public readonly artists = input.required<ArtistSummary[]>();
    /** Says how many songs each one has */
    public readonly counted = input(false, { transform: booleanAttribute });

    protected readonly coverUrl = coverUrl;
}
