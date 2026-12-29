import { DOCUMENT } from '@angular/common';
import { computed, inject, Injectable, signal } from '@angular/core';

import { version } from '../../../../../package.json';

import { CommonTokens } from '../common.tokens';
import { onReturn } from '../functions/on-return.function';

/** ms until it is asked again, in a page that is not closed */
const AGAIN = 60 * 60_000;

/** Whether this page is still the one that the server has. Installed, it can be open for days, and has no button to reload */
@Injectable({ providedIn: 'root' })
export class PageVersionStore {
    private readonly api = inject(CommonTokens.API);
    private readonly document = inject(DOCUMENT);
    private readonly answer = signal<string | undefined>('');
    private readonly seen = signal<string | undefined>(undefined);

    /** Written in the page when it was built */
    public readonly page = version;
    /** Empty when it does not say it, and nothing when it does not answer */
    public readonly server = this.answer.asReadonly();
    public readonly old = computed(() => !!this.server() && this.server() !== version);
    /** Once for each version. The settings go on saying it */
    public readonly news = computed(() => this.old() && this.server() !== this.seen());

    public async load() {
        this.answer.set(
            await this.api.healthCheck().then(
                ({ version = '' }) => version,
                () => undefined,
            ),
        );
    }

    /** A page that has just opened is the last one */
    public watch() {
        onReturn(this.document, AGAIN, () => void this.load());
    }

    public dismiss() {
        this.seen.set(this.server());
    }

    /** What was playing stays in the queue, in its place */
    public reload() {
        this.document.defaultView!.location.reload();
    }
}
