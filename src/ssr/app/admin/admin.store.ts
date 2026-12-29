import { computed, inject, Injectable, signal } from '@angular/core';

import { TranslocoService } from '@jsverse/transloco';

import { ApplicationMember } from '@litline/bia';

import { Access, Catalog, Permission, Person, Profile, Sharing } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { SessionStore } from '@common/stores/session.store';

import { BIA } from './bia.token';
import { accessError } from './functions/access-error.function';

/** The profiles that `scripts/grant-access.mjs` creates */
const USUAL = ['listener', 'curator', 'uploader', 'admin'];

/** Someone who can enter, or could: `person` is missing until it enters for the first time */
export interface IMember {
    id: string;
    name: string;
    profiles: string[];
    person?: Person;
}

/** Everything that `configure` brings */
export const hasPermission = (permissions: readonly Permission[], permission: Permission) =>
    permissions.includes('configure') || permissions.includes(permission);

/** What the administration shows. Who can do what is changed in Bia, with the session of who administrates */
@Injectable()
export class AdminStore {
    private readonly api = inject(CommonTokens.API);
    private readonly session = inject(SessionStore);
    private readonly transloco = inject(TranslocoService);
    private readonly bia = inject(BIA)(this.session.me()?.authUrl ?? '').applications;

    private readonly access = signal<Access | undefined>(undefined);
    /** The only ones with the name of who has never entered */
    private readonly known = signal<ApplicationMember[]>([]);

    public readonly profiles = computed(() => this.access()?.profiles ?? []);
    /** Text of why Bia does not answer. Everything can be seen, but not changed */
    public readonly failure = signal<string | undefined>(undefined);
    /** Only for who also keeps the music */
    public readonly catalog = signal<Catalog | undefined>(undefined);

    /** What the devices give each other */
    public readonly sharing = signal<Sharing | undefined>(undefined);

    /** Whoever has entered, and whoever could */
    public readonly members = computed<IMember[]>(() => {
        const { people = [], profiles = [] } = this.access() ?? {};
        const ids = new Set([...people.map(({ id }) => id), ...profiles.flatMap(({ members }) => members)]);

        return [...ids].map((id) => {
            const person = people.find((one) => one.id === id);

            return {
                id,
                name: person?.name ?? this.known().find((one) => one.id === id)?.name ?? id,
                profiles: profiles.filter(({ members }) => members.includes(id)).map(({ name }) => name),
                ...(person && { person }),
            };
        });
    });

    public async load() {
        const [access, catalog, sharing] = await Promise.all([
            this.api.access(),
            this.session.curates() ? this.api.catalog.get().catch(() => undefined) : undefined,
            this.api.sharing.stats().catch(() => undefined),
        ]);

        this.access.set(access);
        this.catalog.set(catalog);
        this.sharing.set(sharing);
        await this.meet();
    }

    /** The usual ones are translated */
    public titleOf(name: string) {
        return USUAL.includes(name) ? this.transloco.translate<string>(`admin.profiles.names.${name}`) : name;
    }

    /** Accounts of Bia, by the start of the email or the name */
    public search(text: string) {
        return this.bia.search(this.access()!.application, text);
    }

    public async setProfiles(id: string, profiles: string[]) {
        await this.bia.saveMember(this.access()!.application, id, { profiles });
        await this.reread();
        await this.meet();
    }

    public async saveProfile(name: string, permissions: Permission[]) {
        await this.bia.saveProfile(this.access()!.application, name, {
            permissions: [
                'use',
                ...(permissions.includes('configure') ? (['configure'] as const) : []),
                ...(permissions.includes('members') ? (['manageMembers'] as const) : []),
            ],
            levels: {
                catalog: permissions.includes('catalog:manage') ? 'manage' : 'none',
                uploads: permissions.includes('uploads:manage') ? 'manage' : 'none',
            },
        });
        await this.reread();
    }

    public async deleteProfile({ name }: Profile) {
        await this.bia.deleteProfile(this.access()!.application, name);
        await this.reread();
    }

    /** Asking for them again also makes Surco forget what it remembered */
    private async reread() {
        try {
            this.access.set(await this.api.access());
        } catch (error) {
            // It has just taken away its own permission: it was done, and there is nothing else to see
            if ((error as { status?: number }).status !== 403) {
                throw error;
            }
        }

        await this.session.refresh();
    }

    /** Asks Bia for the names, which also says whether it is there */
    private async meet() {
        try {
            this.known.set(await this.bia.members(this.access()!.application));
            this.failure.set(undefined);
        } catch (error) {
            this.failure.set(accessError(error));
        }
    }
}
