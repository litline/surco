import { DatePipe } from '@angular/common';
import { afterNextRender, Component, computed, inject, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton, LlIconButton } from '@litline/design/button';
import { LlDialog } from '@litline/design/dialog';
import { LlIcon } from '@litline/design/icon';
import { LlProgressBar } from '@litline/design/progress-bar';
import { LL_TABS } from '@litline/design/tabs';

import { Profile } from '@package';

import { BytesPipe } from '@common/pipes/bytes.pipe';
import { SessionStore } from '@common/stores/session.store';

import { AdminStore, hasPermission, IMember } from './admin.store';
import { PersonDialog } from './components/person-dialog/person-dialog';
import { PersonPicker } from './components/person-picker/person-picker';
import { ProfileDialog } from './components/profile-dialog/profile-dialog';
import { SharingPanel } from './components/sharing-panel/sharing-panel';

/** Who enters and what each one can do, how much the music takes, and where it is sent from */
@Component({
    selector: 'app-admin',
    imports: [
        ...LL_TABS,
        BytesPipe,
        DatePipe,
        LlAlert,
        LlButton,
        LlIcon,
        LlIconButton,
        LlProgressBar,
        PersonPicker,
        SharingPanel,
        TranslocoPipe,
    ],
    providers: [AdminStore],
    templateUrl: './admin.html',
    styleUrl: './admin.scss',
})
export class Admin {
    private readonly dialog = inject(LlDialog);

    protected readonly session = inject(SessionStore);
    protected readonly store = inject(AdminStore);
    protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
    protected readonly profiles = computed(() =>
        this.store.profiles().map((profile) => ({
            ...profile,
            title: this.store.titleOf(profile.name),
            gives: (['catalog:manage', 'uploads:manage', 'members', 'configure'] as const).filter((one) =>
                one === 'configure'
                    ? profile.permissions.includes(one)
                    : hasPermission(profile.permissions, one) && !profile.permissions.includes('configure'),
            ),
        })),
    );

    constructor() {
        // Bia only knows the browser of who administrates
        afterNextRender(() => void this.load());
    }

    protected async load() {
        if (!this.session.administrates()) {
            return;
        }

        this.state.set('loading');

        try {
            await this.store.load();
            this.state.set('ready');
        } catch {
            this.state.set('error');
        }
    }

    protected titles({ profiles }: IMember) {
        return profiles.map((name) => this.store.titleOf(name)).join(', ');
    }

    protected open(member: IMember) {
        // It says what it can do with the store of this screen
        this.dialog.open(PersonDialog, { variant: 'drawer', data: { member, store: this.store } });
    }

    /** Someone who already had something is opened as it is */
    protected add({ id, name }: { id: string; name?: string }) {
        this.open(this.store.members().find((member) => member.id === id) ?? { id, name: name ?? id, profiles: [] });
    }

    protected openProfile(profile?: Profile) {
        this.dialog.open(ProfileDialog, { variant: 'drawer', data: { profile, store: this.store } });
    }
}
