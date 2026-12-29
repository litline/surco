import { afterNextRender, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlBadge } from '@litline/design/badge';
import { LlButton, LlIconButton } from '@litline/design/button';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlIcon } from '@litline/design/icon';
import { LlInput } from '@litline/design/input';

import { Import } from '@package';

import { JoinPipe } from '@common/pipes/join.pipe';
import { FeedbackService } from '@common/services/feedback.service';

import { readLinks } from '../../../../music/read-link.function';

import { ImportsStore } from '../stores/imports.store';

/** The most that the API takes each time */
const MOST = 50;
/** ms. While something moves, how often it is looked at */
const SOON = 5000;
/** ms. Who picks up the links asks every few seconds, and says something every minute while it works */
const SILENCE = 3 * 60_000;
const COLORS = { waiting: 'neutral', working: 'info', done: 'success', failed: 'error' } as const;

/** Links of YouTube that a program brings, one after another, and that end in drafts */
@Component({
    selector: 'app-imports',
    imports: [
        ...LL_FORM_FIELD_DIRECTIVES,
        JoinPipe,
        LlAlert,
        LlBadge,
        LlButton,
        LlIcon,
        LlIconButton,
        LlInput,
        RouterLink,
        TranslocoPipe,
    ],
    templateUrl: './imports.html',
    styleUrl: './imports.scss',
})
export class ImportsPage {
    private readonly feedback = inject(FeedbackService);
    private readonly store = inject(ImportsStore);

    protected readonly most = MOST;
    protected readonly colors = COLORS;
    protected readonly line = this.store.line;
    protected readonly text = signal('');
    protected readonly working = signal(false);
    /** What each one is, before sending it */
    protected readonly read = computed(() => readLinks(this.text()));
    protected readonly ready = computed(() => {
        const { links, wrong } = this.read();

        return !!links.length && !wrong.length && links.length <= MOST;
    });
    private readonly moves = computed(() => !!this.line()?.imports.some(({ state }) => state === 'waiting' || state === 'working'));
    /** Something waits, and nobody comes for it */
    protected readonly alone = computed(() => {
        const { imports = [], workerAt } = this.line() ?? {};

        return (
            imports.some(({ state }) => state === 'waiting') &&
            !imports.some(({ state }) => state === 'working') &&
            (!workerAt || Date.now() - Date.parse(workerAt) > SILENCE)
        );
    });

    constructor() {
        const destroyed = inject(DestroyRef);

        afterNextRender(() => {
            // What is shown can be of the server, or of the last time
            const timer = setInterval(() => {
                if (this.moves() && !document.hidden) {
                    // The next time, if it can not be now
                    this.store.refresh().catch(() => undefined);
                }
            }, SOON);

            destroyed.onDestroy(() => clearInterval(timer));
        });
    }

    protected nameOf({ title, url }: Import) {
        return title ?? url;
    }

    protected async add() {
        if (!this.ready()) {
            return;
        }

        await this.work(async () => {
            const added = await this.store.add(this.read().links.map(({ url }) => url));

            this.text.set('');
            this.feedback.tell(added ? 'imports.added' : 'imports.known', { count: added });
        });
    }

    protected retry({ id }: Import) {
        return this.work(() => this.store.retry(id));
    }

    protected delete({ id }: Import) {
        return this.work(() => this.store.delete(id));
    }

    private async work(work: () => Promise<void>) {
        this.working.set(true);
        await this.feedback.attempt(work);
        this.working.set(false);
    }
}
