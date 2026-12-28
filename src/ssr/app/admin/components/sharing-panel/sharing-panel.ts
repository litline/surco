import { DatePipe, DecimalPipe, PercentPipe } from '@angular/common';
import { Component, computed, input, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { Sharing } from '@package';

import { BytesPipe } from '@common/pipes/bytes.pipe';

/** From the bottom of each column to the top. The colour goes with what it is */
const KINDS = ['shared', 'direct', 'relayed'] as const;

type Sums = Record<(typeof KINDS)[number], number>;

const totalOf = (sums: Sums) => KINDS.reduce((sum, kind) => sum + sums[kind], 0);
const part = (some: number, all: number) => (all ? some / all : 0);

/** 1, 2 or 5 and zeros: what an axis is read by */
function roundUp(bytes: number) {
    const unit = 10 ** Math.floor(Math.log10(Math.max(1, bytes)));

    return [1, 2, 5, 10].map((times) => times * unit).find((size) => size >= bytes)!;
}

/** How much of the music the devices give each other, and so does not leave from the server */
@Component({
    selector: 'app-sharing-panel',
    imports: [BytesPipe, DatePipe, DecimalPipe, PercentPipe, TranslocoPipe],
    templateUrl: './sharing-panel.html',
    styleUrl: './sharing-panel.scss',
})
export class SharingPanel {
    public readonly sharing = input.required<Sharing>();

    protected readonly kinds = KINDS;
    /** The day that somebody is looking at */
    protected readonly chosen = signal<number | undefined>(undefined);

    protected readonly all = computed(() => {
        const { days } = this.sharing();
        const sum = (key: 'direct' | 'reached' | 'relayed' | 'shared' | 'tries') =>
            days.reduce((all, day) => all + day[key], 0);
        const sums = { shared: sum('shared'), direct: sum('direct'), relayed: sum('relayed') };
        const total = totalOf(sums);

        return {
            ...sums,
            ...{ total, tries: sum('tries'), reached: sum('reached') },
            ...{ sharedPart: part(sums.shared, total), relayedPart: part(sums.relayed, total) },
        };
    });
    protected readonly top = computed(() => roundUp(Math.max(...this.sharing().days.map(totalOf))));
    protected readonly days = computed(() =>
        this.sharing().days.map((day) => {
            const total = totalOf(day);

            return {
                ...day,
                total,
                sharedPart: part(day.shared, total),
                parts: KINDS.filter((kind) => day[kind]).map((kind) => ({ kind, height: (day[kind] / this.top()) * 100 })),
            };
        }),
    );
    protected readonly seen = computed(() => {
        const index = this.chosen();

        return index === undefined ? undefined : { ...this.days()[index], place: ((index + 0.5) / this.days().length) * 100 };
    });

    protected move(event: Event, step: number) {
        const last = this.days().length - 1;

        event.preventDefault();
        this.chosen.update((day) => Math.min(last, Math.max(0, (day ?? last + (step < 0 ? 1 : 0)) + step)));
    }
}
