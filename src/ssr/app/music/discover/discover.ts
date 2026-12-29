import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LlCover, LlCoverTile } from '@litline/design/cover';
import { LlGlyph } from '@litline/design/glyph';
import { LlIcon } from '@litline/design/icon';
import { LlShelf } from '@litline/design/shelf';

import { coverUrl } from '@common/functions/cover-url.function';

import { AlbumShelf } from '../components/album-shelf/album-shelf';
import { HabitShelf } from '../components/habit-shelf/habit-shelf';
import { Nothing } from '../components/nothing/nothing';
import { MusicStore } from '../music.store';

const WAYS = ['genres', 'moods', 'decades'] as const;
const WORDS = ['genres', 'decades'] as const;

/** Where to find something new: what this person may like and why, and other ways to begin */
@Component({
    selector: 'app-discover',
    imports: [
        AlbumShelf,
        HabitShelf,
        LlButton,
        LlCover,
        LlCoverTile,
        LlGlyph,
        LlIcon,
        LlShelf,
        Nothing,
        RouterLink,
        TranslocoPipe,
    ],
    templateUrl: './discover.html',
    styleUrl: './discover.scss',
})
export class Discover {
    private readonly music = inject(MusicStore);

    protected readonly coverUrl = coverUrl;
    protected readonly found = this.music.explore.data;
    protected readonly problem = this.music.explore.problem;
    protected readonly ways = computed(() =>
        WAYS.map((kind) => {
            const words: { word: number | string; tracks: number; coverId?: string }[] = this.found()?.ways[kind] ?? [];

            return { kind, words: words.map((way) => ({ ...way, query: { [kind]: way.word } })) };
        }).filter(({ words }) => words.length),
    );
    protected readonly empty = computed(() => !this.found()?.albums.length && !this.ways().length);
    /** Of what it listens to, how much each thing is. The longest bar is the first one */
    protected readonly parts = computed(() => {
        const taste = this.found()?.taste;

        return WORDS.map((kind) => {
            const words: { word: number | string; part: number }[] = taste?.[kind] ?? [];

            return {
                kind,
                words: words.map(({ word, part }) => ({
                    word,
                    part: Math.round(part * 100),
                    width: (100 * part) / words[0].part,
                })),
            };
        }).filter(({ words }) => words.length);
    });
}
