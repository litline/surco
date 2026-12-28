import { DOCUMENT } from '@angular/common';
import { Component, inject } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlOption, LlTheme } from '@litline/design/core';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlIcon } from '@litline/design/icon';
import { LlSelect } from '@litline/design/select';
import { LlSlideToggle } from '@litline/design/slide-toggle';

import { Language, LANGUAGE_PARAM, LANGUAGES } from '@common/i18n/language.const';
import { APP_LANGUAGE } from '@common/i18n/language.provider';
import { SessionStore } from '@common/stores/session.store';

import { SharingStore } from '../sharing/sharing.store';

/** What each one chooses for this device */
@Component({
    selector: 'app-settings',
    imports: [...LL_FORM_FIELD_DIRECTIVES, LlIcon, LlOption, LlSelect, LlSlideToggle, TranslocoPipe],
    templateUrl: './settings.html',
    styleUrl: './settings.scss',
})
export class SettingsPage {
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

    /** The server keeps the choice in a cookie, and gives the page again in that language */
    protected speak(language: Language) {
        if (language !== this.language) {
            this.document.defaultView!.location.assign(`/settings?${LANGUAGE_PARAM}=${language}`);
        }
    }
}
