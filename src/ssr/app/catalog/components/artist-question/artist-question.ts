import { Component, computed, inject, input, output } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton } from '@litline/design/button';
import { LlCover } from '@litline/design/cover';

import { coverUrl } from '@common/functions/cover-url.function';

import { IAlbumDraft } from '../../../../../music/album-draft.interface';
import { keyOf } from '../../../../../music/key-of.function';
import { labelOf } from '../../../../../music/label-of.function';
import { IPerson, IWho } from '../../../../../music/people.class';

import { CatalogStore } from '../../stores/catalog.store';
import { ArtistFacts } from '../artist-facts/artist-facts';
import { injectNamesake } from '../namesake-dialog/inject-namesake.function';

/** Which one of the ones with this name is it, or whether it is one more. Says how the chosen one is written */
@Component({
    selector: 'app-artist-question',
    imports: [ArtistFacts, LlAlert, LlButton, LlCover, TranslocoPipe],
    template: `
        <ll-alert color="warning" icon="warning">
            {{ (who().state === 'stranger' ? 'who.stranger' : 'who.unsure') | transloco: { name: who().name } }}
            @if (songs(); as titles) {
                <span class="surco-muted">{{ 'who.in' | transloco: { songs: titles } }}</span>
            }
            <div class="choices" role="group" [attr.aria-label]="'who.unsure' | transloco: { name: who().name }">
                @for (person of people(); track labelOf(person)) {
                    <button class="choice" type="button" (click)="chosen.emit(labelOf(person))">
                        <ll-cover shape="round" size="36" [src]="coverUrl(person.photoId, 'small')" [name]="person.name" />
                        <span>
                            <span class="ll-body-md">{{ labelOf(person) }}</span>
                            <app-artist-facts class="ll-body-sm surco-muted" [person]="person" />
                        </span>
                    </button>
                }
                <button ll-button size="sm" type="button" (click)="another()">
                    {{ 'who.another' | transloco: { name: shared() } }}
                </button>
            </div>
        </ll-alert>
    `,
    styles: `
        @use '@litline/design' as ll;

        .choices {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 8px;
            margin-top: 8px;
        }

        .choice {
            display: flex;
            align-items: center;
            gap: 10px;
            min-width: 0;
            padding: 6px 12px 6px 6px;
            border: 1px solid var(--ll-rule);
            border-radius: var(--ll-radius);
            background: var(--ll-raised);
            color: var(--ll-ink);
            text-align: start;
            overflow-wrap: anywhere;
            cursor: pointer;

            &:hover {
                background: var(--ll-hover);
            }

            &:focus-visible {
                @include ll.focused;
            }

            > span {
                display: grid;
            }
        }
    `,
})
export class ArtistQuestion {
    public readonly who = input.required<IWho>();
    public readonly album = input.required<IAlbumDraft>();
    public readonly chosen = output<string>();

    private readonly catalog = inject(CatalogStore).people;
    private readonly askNamesake = injectNamesake();

    protected readonly coverUrl = coverUrl;
    protected readonly labelOf = labelOf;
    protected readonly shared = computed(() => this.catalog().sharedName(this.who().name) ?? this.who().name);
    /** Who it probably is goes first */
    protected readonly people = computed(() => {
        const { name, person } = this.who();
        const all = new Set<IPerson>([
            ...(person ? [person, ...this.catalog().namesakes(person)] : []),
            ...this.catalog().called(name),
        ]);

        return [...all];
    });
    /** Of a guest, where it plays */
    protected readonly songs = computed(() => {
        const { artist, songs } = this.album();
        const key = keyOf(this.who().name);

        return keyOf(artist) === key
            ? ''
            : songs
                  .filter(({ artists }) => artists.some((name) => keyOf(name) === key))
                  .map(({ title }) => title)
                  .join(', ');
    });

    protected async another() {
        const label = await this.askNamesake(this.shared());

        if (label) {
            this.chosen.emit(label);
        }
    }
}
