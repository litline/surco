import { computed, DOCUMENT, inject, Injectable, REQUEST, signal } from '@angular/core';

import { Installer } from '@package';

import { CommonTokens } from '../common.tokens';
import { androidVersion } from '../functions/android-version.function';
import { onReturn } from '../functions/on-return.function';
import { onceRendered } from '../functions/once-rendered.function';
import { systemOf } from '../functions/system-of.function';

import { appVersion } from '../../native/app-version.function';

/** The first one of each system is the one that is recommended there */
const ORDER: Installer['format'][] = ['exe', 'deb', 'AppImage', 'apk'];
/** The first Android where the app can be installed (`minSdk` in native/android/kotlin/build.gradle.kts) */
const FIRST_ANDROID = 14;
/** ms until it is asked again, in an app that is not closed */
const AGAIN = 60 * 60_000;
/** The version that somebody does not want to hear about */
const SEEN = 'surco-app-seen';

/** The app that can be installed, and which one is for this device */
@Injectable({ providedIn: 'root' })
export class InstallersStore {
    private readonly api = inject(CommonTokens.API);
    private readonly request = inject(REQUEST, { optional: true });
    private readonly document = inject(DOCUMENT);
    private readonly window = this.document.defaultView;
    private readonly installers = signal<Installer[]>([]);
    private readonly app = signal<string | undefined>(undefined);
    private readonly android = signal<number | undefined>(undefined);
    private readonly seen = signal<string | null>(null);
    // It is only an offer: without it, everything else works
    private readonly first = onceRendered('INSTALLERS', () => this.api.installers().catch(() => []));

    /** The same in the server and in the browser */
    private readonly system = systemOf(
        this.request?.headers.get('user-agent') ?? this.window?.navigator?.userAgent ?? '',
    );

    public readonly all = this.installers.asReadonly();
    /** An old Android could download it, and not install it */
    public readonly recommended = computed(() =>
        (this.android() ?? FIRST_ANDROID) < FIRST_ANDROID
            ? undefined
            : this.all().find(({ system }) => system === this.system),
    );
    public readonly others = computed(() => this.all().filter((one) => one !== this.recommended()));

    /** The one that is installed. Nothing in a browser, and empty in the ones that do not say it */
    public readonly installed = this.app.asReadonly();
    /** What the app of this device can be changed for. Linux has two, and the app does not say which one it is */
    public readonly newer = computed(() => {
        const installed = this.installed();

        return installed === undefined
            ? []
            : this.all().filter(
                  ({ system, version }) =>
                      system === this.system && version.localeCompare(installed, 'en', { numeric: true }) > 0,
              );
    });
    /** Only once for each version. The settings go on saying it */
    public readonly news = computed(() => this.newer().filter(({ version }) => version !== this.seen()));

    /** In a browser, whether the app is for this device. In the app, which can be open for days. The web that it shows is always the last one, but the app itself is not */
    public async watch() {
        this.seen.set(this.window!.localStorage.getItem(SEEN));
        this.app.set(await appVersion());

        if (this.app() === undefined) {
            this.android.set(await androidVersion(this.window!.navigator));
        } else {
            onReturn(this.document, AGAIN, () => void this.load());
        }
    }

    public dismiss() {
        const [{ version }] = this.newer();

        this.window!.localStorage.setItem(SEEN, version);
        this.seen.set(version);
    }

    public async load() {
        const installers = await this.first();

        this.installers.set([...installers].sort((a, b) => ORDER.indexOf(a.format) - ORDER.indexOf(b.format)));
    }
}
