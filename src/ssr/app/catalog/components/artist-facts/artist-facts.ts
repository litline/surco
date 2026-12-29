import { Component, computed, input } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { JoinPipe } from '@common/pipes/join.pipe';

import { IPerson } from '../../../../../music/people.class';

/** What is needed to know which one it is: `12 discos · Grunge · 1989–1994` */
@Component({
    selector: 'app-artist-facts',
    imports: [JoinPipe, TranslocoPipe],
    template: `{{
        [
            !person().id
                ? ('who.toCreate' | transloco)
                : person().albums
                  ? ((person().albums === 1 ? 'artists.album' : 'artists.albums') | transloco: { count: person().albums })
                  : ((person().songs === 1 ? 'albums.song' : 'albums.songs') | transloco: { count: person().songs }),
            person().genres?.join(', '),
            years(),
        ] | join
    }}`,
})
export class ArtistFacts {
    public readonly person = input.required<IPerson>();

    protected readonly years = computed(() => {
        const { from, to } = this.person();

        return from === to ? from?.toString() : `${from}–${to}`;
    });
}
