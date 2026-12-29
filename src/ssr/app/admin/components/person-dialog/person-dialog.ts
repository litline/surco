import { DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton } from '@litline/design/button';
import { LlCheckbox } from '@litline/design/checkbox';
import { LL_DIALOG, LL_DIALOG_DATA } from '@litline/design/dialog';

import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { AdminStore, hasPermission, IMember } from '../../admin.store';
import { accessError } from '../../functions/access-error.function';

const GIVEN = ['catalog:manage', 'uploads:manage', 'members', 'configure'] as const;

/** Card of someone: its profiles, and what they let it do */
@Component({
    selector: 'app-person-dialog',
    imports: [...LL_DIALOG, DatePipe, LlAlert, LlButton, LlCheckbox, TranslocoPipe],
    templateUrl: './person-dialog.html',
    styleUrl: './person-dialog.scss',
})
export class PersonDialog {
    protected readonly ref = inject<DialogRef<void>>(DialogRef);
    protected readonly data = inject<{ member: IMember; store: AdminStore }>(LL_DIALOG_DATA);
    protected readonly session = inject(SessionStore);
    private readonly feedback = inject(FeedbackService);

    protected readonly store = this.data.store;
    protected readonly person = this.data.member.person;
    protected readonly working = signal(false);
    protected readonly chosen = signal<ReadonlySet<string>>(new Set(this.data.member.profiles));

    protected readonly profiles = computed(() =>
        this.store.profiles().map((profile) => ({
            ...profile,
            title: this.store.titleOf(profile.name),
            // Nobody can give what it does not have
            covered: profile.permissions.every((one) => hasPermission(this.session.me()?.permissions ?? [], one)),
        })),
    );
    /** What it will be able to do with what is chosen. Nothing when it can not even enter */
    protected readonly can = computed(() => {
        const given = this.store
            .profiles()
            .filter(({ name }) => this.chosen().has(name))
            .flatMap(({ permissions }) => permissions);

        return given.length ? GIVEN.filter((one) => hasPermission(given, one)) : undefined;
    });
    protected readonly changed = computed(
        () => [...this.chosen()].sort().join() !== [...this.data.member.profiles].sort().join(),
    );

    protected toggle(name: string, has: boolean) {
        this.chosen.update((chosen) => new Set(has ? [...chosen, name] : [...chosen].filter((one) => one !== name)));
    }

    protected async save() {
        this.working.set(true);
        const saved = await this.feedback.attempt(
            () => this.store.setProfiles(this.data.member.id, [...this.chosen()]),
            accessError,
        );
        this.working.set(false);

        if (saved) {
            this.ref.close();
        }
    }
}
