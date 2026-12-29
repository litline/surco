import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { computed, DestroyRef, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';

import { Me, Permission } from '@package';

import { CommonTokens } from '../common.tokens';
import { onceRendered } from '../functions/once-rendered.function';

import { DeviceStore } from '../../device/device.store';

/** ms until what does not answer is given for lost */
const PATIENCE = 4000;
/** ms until it is asked again, while Surco does not answer */
const AGAIN = 15_000;

type Session = { state: 'anonymous' | 'error' } | { state: 'known'; me: Me };

/** Who is using Surco, and what it can do */
@Injectable({ providedIn: 'root' })
export class SessionStore {
    private readonly api = inject(CommonTokens.API);
    private readonly session = signal<Session>({ state: 'anonymous' });
    private readonly device = inject(DeviceStore);
    private readonly window = isPlatformBrowser(inject(PLATFORM_ID)) ? inject(DOCUMENT).defaultView : null;
    private readonly alone = signal(false);
    private timer?: ReturnType<typeof setTimeout>;
    private readonly first = onceRendered('SESSION', () => this.ask());

    public readonly me = computed(() => {
        const session = this.session();

        return session.state === 'known' ? session.me : undefined;
    });
    public readonly state = computed(() => {
        const me = this.me();

        if (!me) {
            return this.session().state as 'anonymous' | 'error';
        }

        return me.permissions.includes('use') ? 'ready' : 'forbidden';
    });

    /** Surco does not answer: there is only what this device keeps */
    public readonly offline = this.alone.asReadonly();

    /** Writes, publishes and withdraws the music */
    public readonly curates = computed(() => this.can('catalog:manage'));

    /** Also brings more. What arrives has to be written, so alone it is of no use */
    public readonly uploads = computed(() => this.curates() && this.can('uploads:manage'));

    /** Decides who enters, or what the profiles give */
    public readonly administrates = computed(() => this.can('members') || this.can('configure'));

    public can(permission: Permission) {
        return !!this.me()?.permissions.includes(permission);
    }

    constructor() {
        const lost = () => this.lose();
        const back = () => void this.refresh();

        this.window?.addEventListener('offline', lost);
        this.window?.addEventListener('online', back);
        inject(DestroyRef).onDestroy(() => {
            clearTimeout(this.timer);
            this.window?.removeEventListener('offline', lost);
            this.window?.removeEventListener('online', back);
        });
    }

    public async load() {
        // It has just been asked, before going to the screen of what is here. It is asked again in a while
        if (this.alone()) {
            return;
        }

        await this.settle(await this.first());
    }

    public async refresh() {
        await this.settle(await this.ask());
    }

    /** What the device keeps follows what Surco says of this person */
    private async settle(session: Session) {
        clearTimeout(this.timer);

        if (session.state === 'error') {
            // What is on the screen is still useful. Without anything, there may be something kept
            const person = this.me() ?? (await this.device.last());

            if (person) {
                this.session.set({ state: 'known', me: person });
                this.lose();
            } else {
                this.session.set(session);
            }

            return;
        }

        this.session.set(session);
        this.alone.set(false);

        if (session.state !== 'known') {
            void this.device.close();
        } else if (this.can('use')) {
            void this.device.enter(session.me);
        } else {
            void this.device.wipe();
        }
    }

    private lose() {
        if (this.me()) {
            this.alone.set(true);
            clearTimeout(this.timer);
            this.timer = setTimeout(() => void this.refresh(), AGAIN);
        }
    }

    private async ask(): Promise<Session> {
        try {
            return { state: 'known', me: await this.answered(this.api.me()) };
        } catch (error) {
            return { state: (error as { status?: number }).status === 401 ? 'anonymous' : 'error' };
        }
    }

    /** With a signal that is there but does not work, a browser waits for minutes */
    private answered<T>(answer: Promise<T>): Promise<T> {
        return this.window
            ? Promise.race([
                  answer,
                  new Promise<never>((_, reject) => setTimeout(() => reject(new Error('No answer')), PATIENCE)),
              ])
            : answer;
    }
}
