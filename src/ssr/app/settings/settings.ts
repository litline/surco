import { DOCUMENT } from '@angular/common';
import { afterNextRender, Component, computed, inject, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton } from '@litline/design/button';
import { LlOption, LlTheme } from '@litline/design/core';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlIcon } from '@litline/design/icon';
import { LlSelect } from '@litline/design/select';
import { LlSlideToggle } from '@litline/design/slide-toggle';

import { CommonTokens } from '@common/common.tokens';
import { Language, LANGUAGE_PARAM, LANGUAGES } from '@common/i18n/language.const';
import { APP_LANGUAGE } from '@common/i18n/language.provider';
import { SessionStore } from '@common/stores/session.store';

import { version } from '../../../../package.json';

import { appVersion } from '../native/app-version.function';
import { SharingStore } from '../sharing/sharing.store';

/** What each one chooses for this device */
@Component({
    selector: 'app-settings',
    imports: [
        ...LL_FORM_FIELD_DIRECTIVES,
        LlAlert,
        LlButton,
        LlIcon,
        LlOption,
        LlSelect,
        LlSlideToggle,
        TranslocoPipe,
    ],
    templateUrl: './settings.html',
    styleUrl: './settings.scss',
})
export class SettingsPage {
    private readonly api = inject(CommonTokens.API);
    private readonly document = inject(DOCUMENT);

    protected readonly session = inject(SessionStore);
    protected readonly sharing = inject(SharingStore);
    protected readonly theme = inject(LlTheme);
    protected readonly language = inject(APP_LANGUAGE);
    protected readonly languages = LANGUAGES;
    protected readonly themes = ['system', 'light', 'dark'] as const;
    /** What sharing brings, and what it takes */
    protected readonly reasons = [
        { icon: 'person', key: 'you' },
        { icon: 'group', key: 'all' },
        { icon: 'wifi', key: 'cost' },
        { icon: 'lock', key: 'privacy' },
    ];
    /** The one of this page, which was written in it when it was built: the server may have another one by now */
    protected readonly version = version;
    /** Empty when it does not say it, and nothing when it does not answer */
    protected readonly server = signal<string | undefined>('');
    /** Only in the app */
    protected readonly app = signal<string | undefined>(undefined);
    protected readonly old = computed(() => !!this.server() && this.server() !== version);

    constructor() {
        afterNextRender(() => {
            void this.api.healthCheck().then(
                ({ version = '' }) => this.server.set(version),
                () => this.server.set(undefined),
            );
            void appVersion().then((version) => this.app.set(version));
        });
    }

    protected reload() {
        this.document.defaultView!.location.reload();
    }

    /** The server keeps the choice in a cookie, and gives the page again in that language */
    protected speak(language: Language) {
        if (language !== this.language) {
            this.document.defaultView!.location.assign(`/settings?${LANGUAGE_PARAM}=${language}`);
        }
    }
}
