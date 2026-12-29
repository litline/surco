import { ApplicationConfig, isDevMode, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideClientHydration, withEventReplay } from '@angular/platform-browser';
import {
    ActivatedRouteSnapshot,
    provideRouter,
    withComponentInputBinding,
    withPreloading,
    withViewTransitions,
} from '@angular/router';

import { provideTransloco } from '@jsverse/transloco';

import { provideLlTheme } from '@litline/design/core';

import { shareCover } from '@common/functions/share-cover.function';
import { DEFAULT_LANGUAGE, LANGUAGES } from '@common/i18n/language.const';
import { provideLanguage } from '@common/i18n/language.provider';
import { provideLlIntlTranslations } from '@common/i18n/ll-intl.provider';
import { provideApi } from '@common/providers/api.provider';
import { CalmPreloading } from '@common/providers/calm-preloading.strategy';

import { routes } from './app.routes';
import { isLinuxApp } from './native/is-app.function';
import { AppTranslocoLoader } from './transloco-loader';

const pathOf = (route: ActivatedRouteSnapshot): string =>
    [...route.url.map(String), ...route.children.map(pathOf)].join('/');

export const appConfig: ApplicationConfig = {
    providers: [
        provideBrowserGlobalErrorListeners(),
        provideRouter(
            routes,
            withComponentInputBinding(),
            // Once the first one is seen, the rest do not wait for their code
            withPreloading(CalmPreloading),
            withViewTransitions({
                skipInitialTransition: true,
                // Another part of the catalogue does not change the screen
                onViewTransitionCreated: ({ transition, from, to }) => {
                    if (pathOf(from) === pathOf(to) || isLinuxApp()) {
                        transition.skipTransition();
                    } else {
                        shareCover(document, `/${pathOf(to)}`, transition.finished);
                    }
                },
            }),
        ),
        provideApi(),
        provideClientHydration(withEventReplay()),
        // With the blue of Vitral. Follows the operating system until the user picks a scheme in the toolbar
        provideLlTheme({ app: 'surco', defaultMode: 'system', storageKey: 'surco-theme' }),
        provideTransloco({
            config: {
                availableLangs: [...LANGUAGES],
                defaultLang: DEFAULT_LANGUAGE,
                prodMode: !isDevMode(),
            },
            loader: AppTranslocoLoader,
        }),
        provideLanguage(),
        provideLlIntlTranslations(),
    ],
};
