import { DialogRef } from '@angular/cdk/dialog';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LL_DIALOG, LL_DIALOG_DATA } from '@litline/design/dialog';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlInput } from '@litline/design/input';
import { LlSlideToggle } from '@litline/design/slide-toggle';

import { Permission, Profile } from '@package';

import { FeedbackService } from '@common/services/feedback.service';

import { AdminStore } from '../../admin.store';
import { accessError } from '../../functions/access-error.function';
import { slug } from '../../functions/slug.function';

const GIVEN = ['configure', 'catalog:manage', 'uploads:manage', 'members'] as const;

/** Creates a profile, or changes what it gives. All of them let listen */
@Component({
    selector: 'app-profile-dialog',
    imports: [
        ...LL_DIALOG,
        ...LL_FORM_FIELD_DIRECTIVES,
        FormsModule,
        LlButton,
        LlInput,
        LlSlideToggle,
        TranslocoPipe,
    ],
    templateUrl: './profile-dialog.html',
    styleUrl: './profile-dialog.scss',
})
export class ProfileDialog {
    protected readonly ref = inject<DialogRef<void>>(DialogRef);
    protected readonly data = inject<{ profile?: Profile; store: AdminStore }>(LL_DIALOG_DATA);
    private readonly feedback = inject(FeedbackService);

    protected readonly given = GIVEN;
    protected readonly store = this.data.store;
    protected readonly profile = this.data.profile;
    protected readonly working = signal(false);
    protected readonly title = signal('');
    protected readonly gives = signal<ReadonlySet<Permission>>(new Set(this.profile?.permissions));

    protected toggle(permission: Permission, has: boolean) {
        this.gives.update((gives) => {
            const changed = new Set(gives);

            if (has) {
                changed.add(permission);
            } else {
                changed.delete(permission);
            }

            // Who brings songs has to be able to write them
            if (permission === 'uploads:manage' && has) {
                changed.add('catalog:manage');
            } else if (permission === 'catalog:manage' && !has) {
                changed.delete('uploads:manage');
            }

            return changed;
        });
    }

    protected save() {
        const taken = this.store.profiles().map(({ name }) => name);
        const gives = this.gives();

        return this.attempt(() =>
            this.store.saveProfile(
                this.profile?.name ?? slug(this.title(), taken),
                // With everything, the rest would only be there to be forgotten when it is taken away
                gives.has('configure') ? ['configure'] : [...gives],
            ),
        );
    }

    protected async remove() {
        const profile = this.profile!;
        const params = { name: this.store.titleOf(profile.name), count: profile.members.length };

        if (await this.feedback.confirm('admin.profiles.delete', params)) {
            await this.attempt(() => this.store.deleteProfile(profile));
        }
    }

    private async attempt(work: () => Promise<void>) {
        this.working.set(true);
        const done = await this.feedback.attempt(work, accessError);
        this.working.set(false);

        if (done) {
            this.ref.close();
        }
    }
}
