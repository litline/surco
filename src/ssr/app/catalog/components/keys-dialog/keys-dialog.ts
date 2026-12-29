import { DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LL_DIALOG } from '@litline/design/dialog';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlInput } from '@litline/design/input';

import { UploadKey } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { FeedbackService } from '@common/services/feedback.service';

/** What programs use to upload without a screen. Each key is only seen when it is made */
@Component({
    selector: 'app-keys-dialog',
    imports: [...LL_DIALOG, ...LL_FORM_FIELD_DIRECTIVES, DatePipe, LlButton, LlInput, TranslocoPipe],
    template: `
        <ll-dialog-header>
            <h2 llDialogTitle>{{ 'keys.title' | transloco }}</h2>
        </ll-dialog-header>
        <ll-dialog-content class="content">
            <p class="ll-body-md">{{ 'keys.text' | transloco }}</p>
            @if (made(); as key) {
                <p class="ll-body-sm">{{ 'keys.made' | transloco }}</p>
                <code class="surco-break">{{ key }}</code>
            }
            <form (submit)="$event.preventDefault(); create(name.value); name.value = ''">
                <ll-form-field>
                    <ll-label>{{ 'keys.name' | transloco }}</ll-label>
                    <input #name llInput maxlength="100" autocomplete="off" />
                    <ll-hint>{{ 'keys.nameHint' | transloco }}</ll-hint>
                </ll-form-field>
                <button ll-button type="submit" [disabled]="working()">{{ 'keys.create' | transloco }}</button>
            </form>
            <ul>
                @for (key of keys(); track key.id) {
                    <li>
                        <span>
                            <span class="ll-body-md surco-break">{{ key.name }}</span>
                            <span class="ll-body-sm surco-muted">
                                {{ 'keys.expires' | transloco: { date: (key.expiresAt | date: 'shortDate') } }}
                                @if (key.usedAt) {
                                    · {{ 'keys.used' | transloco: { date: (key.usedAt | date: 'shortDate') } }}
                                }
                            </span>
                        </span>
                        <button
                            ll-button
                            size="sm"
                            type="button"
                            [disabled]="working()"
                            [attr.aria-label]="'keys.deleteOne' | transloco: { name: key.name }"
                            (click)="delete(key)"
                        >
                            {{ 'keys.delete' | transloco }}
                        </button>
                    </li>
                }
            </ul>
        </ll-dialog-content>
        <ll-dialog-actions>
            <button ll-button="text" type="button" (click)="ref.close()">{{ 'close' | transloco }}</button>
        </ll-dialog-actions>
    `,
    styles: `
        .content,
        form,
        ul {
            display: grid;
            gap: 12px;
        }

        form {
            justify-items: start;
        }

        ll-form-field {
            width: 100%;
        }

        p,
        ul {
            margin: 0;
            padding: 0;
            list-style: none;
        }

        code {
            padding: 10px;
            border: 1px solid var(--ll-rule);
            border-radius: var(--ll-radius);
            user-select: all;
        }

        li {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 12px;
        }

        li > span {
            display: grid;
        }
    `,
})
export class KeysDialog {
    private readonly api = inject(CommonTokens.API);
    private readonly feedback = inject(FeedbackService);

    protected readonly ref = inject(DialogRef);
    protected readonly keys = signal<UploadKey[]>([]);
    /** The value of the last one */
    protected readonly made = signal<string | undefined>(undefined);
    protected readonly working = signal(false);

    constructor() {
        void this.work(() => this.load());
    }

    protected async create(name: string) {
        if (name.trim()) {
            await this.work(async () => {
                this.made.set((await this.api.keys.create(name.trim())).key);
                await this.load();
            });
        }
    }

    protected async delete({ id, name }: UploadKey) {
        if (await this.feedback.confirm('keys.sure', { name })) {
            await this.work(async () => {
                await this.api.keys.delete(id);
                await this.load();
            });
        }
    }

    private async load() {
        this.keys.set(await this.api.keys.list());
    }

    private async work(work: () => Promise<void>) {
        this.working.set(true);
        await this.feedback.attempt(work, (error) =>
            (error as { code?: string }).code === 'TOO_MANY_KEYS' ? 'keys.many' : 'error',
        );
        this.working.set(false);
    }
}
