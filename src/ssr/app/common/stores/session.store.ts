import { computed, inject, Injectable, signal } from '@angular/core';

import { Me, Permission } from '@package';

import { CommonTokens } from '../common.tokens';
import { onceRendered } from '../functions/once-rendered.function';

type Session = { state: 'anonymous' | 'error' } | { state: 'known'; me: Me };

/** Who is using Surco, and what it can do */
@Injectable({ providedIn: 'root' })
export class SessionStore {
    private readonly api = inject(CommonTokens.API);
    private readonly session = signal<Session>({ state: 'anonymous' });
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

    /** Uploads, writes and publishes the music */
    public readonly curates = computed(() => this.can('catalog:manage'));

    /** Decides who enters, or what the profiles give */
    public readonly administrates = computed(() => this.can('members') || this.can('configure'));

    public can(permission: Permission) {
        return !!this.me()?.permissions.includes(permission);
    }

    public async load() {
        this.session.set(await this.first());
    }

    public async refresh() {
        const session = await this.ask();

        // It is only a moment without network: what is on the screen is still useful
        if (session.state !== 'error') {
            this.session.set(session);
        }
    }

    private async ask(): Promise<Session> {
        try {
            return { state: 'known', me: await this.api.me() };
        } catch (error) {
            return { state: (error as { status?: number }).status === 401 ? 'anonymous' : 'error' };
        }
    }
}
