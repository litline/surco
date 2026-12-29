import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlCoverTile } from '@litline/design/cover';
import { LlShelf } from '@litline/design/shelf';

import { HabitSummary } from '@package';

import { coverUrl } from '@common/functions/cover-url.function';

import { lineOf } from '../../../mine/habits.const';

/** The lists that come from what this person listens to */
@Component({
    selector: 'app-habit-shelf',
    imports: [LlCoverTile, LlShelf, RouterLink, TranslocoPipe],
    template: `
        <ll-shelf [label]="label()">
            @for (one of lists(); track one.id) {
                <a
                    ll-cover-tile
                    [name]="'mine.habits.' + one.id | transloco"
                    [line]="one.line.key | transloco: one.line.params"
                    [src]="coverUrl(one.coverId)"
                    [routerLink]="['/mine', one.id]"
                ></a>
            }
        </ll-shelf>
    `,
})
export class HabitShelf {
    public readonly label = input.required<string>();
    public readonly habits = input.required<HabitSummary[]>();

    protected readonly coverUrl = coverUrl;
    protected readonly lists = computed(() => this.habits().map((habit) => ({ ...habit, line: lineOf(habit) })));
}
