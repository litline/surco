import { inject, injectable } from 'inversify';

import { AREAS, Permission, Profile } from '../../../package';

import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { unavailable } from '../../crosscutting/common/errors/http-error';

import { PERMISSIONS } from '../consts/permissions.const';
import { IAccessService } from '../interfaces/access.service.interface';

interface ITuple {
    object: string;
    relation: string;
    subject_id?: string;
    subject_set?: { namespace: string; object: string; relation: string };
}

/** How long a permission is remembered. Taking it away takes this much to be noticed */
const MEMORY = 30_000;

/**
 * Permissions, which live in Keto: `Application:surco` for the ones of all of it, `Resource:surco/<area>` for each part,
 * and the profiles, which are the roles `Role:surco/<profile>`. We only read them: they are changed in Bia, with the session of who does it
 */
@injectable()
export class AccessService implements IAccessService {
    private readonly known = new Map<string, { until: number; answer: Promise<ReadonlySet<Permission>> }>();

    constructor(
        @inject(CommonTokens.IEnvironmentService)
        private readonly environment: Pick<IEnvironmentService, 'ketoApplication' | 'ketoReadUrl'>,
    ) {}

    public permissions(userId: string) {
        const now = Date.now();
        const known = this.known.get(userId);

        if (known && known.until > now) {
            return known.answer;
        }

        // Whoever left is forgotten
        this.known.forEach(({ until }, id) => until <= now && this.known.delete(id));

        const answer = this.ask(userId);
        this.known.set(userId, { until: now + MEMORY, answer });
        answer.catch(() => this.known.delete(userId));

        return answer;
    }

    public async profiles() {
        const application = this.environment.ketoApplication;
        const [whole, ...areas] = await Promise.all([
            this.tuples({ namespace: 'Application', object: application }),
            ...Object.keys(AREAS).map((area) =>
                this.tuples({ namespace: 'Resource', object: `${application}/${area}` }),
            ),
        ]);
        const found = new Map<string, Set<Permission>>();

        for (const { object, relation, subject_set: role } of [...whole, ...areas.flat()]) {
            const area = object.slice(application.length + 1) || undefined;
            const given = PERMISSIONS.find((one) => one.area === area && one.given.test(relation));

            if (given && role?.namespace === 'Role' && role.object.startsWith(`${application}/`)) {
                const name = role.object.slice(application.length + 1);

                found.set(name, (found.get(name) ?? new Set()).add(given.permission));
            }
        }

        // It is asked after changing them: who does it has to see it
        this.known.clear();

        return {
            application,
            profiles: await Promise.all(
                [...found]
                    .sort(([one], [other]) => one.localeCompare(other))
                    .map(
                        async ([name, permissions]): Promise<Profile> => ({
                            name,
                            permissions: PERMISSIONS.map(({ permission }) => permission).filter((one) =>
                                permissions.has(one),
                            ),
                            members: await this.members(`${application}/${name}`),
                        }),
                    ),
            ),
        };
    }

    private async members(role: string) {
        const tuples = await this.tuples({ namespace: 'Role', object: role, relation: 'members_user' });

        // Keto lets the same one be written twice
        return [...new Set(tuples.flatMap(({ subject_id }) => subject_id ?? []))];
    }

    /** Of every page */
    private async tuples(query: Record<string, string>) {
        const tuples: ITuple[] = [];
        let next = '';

        do {
            const page = await this.call<{ relation_tuples?: ITuple[]; next_page_token?: string }>(
                `/relation-tuples?${new URLSearchParams({ ...query, ...(next && { page_token: next }) })}`,
            );

            tuples.push(...(page.relation_tuples ?? []));
            next = page.next_page_token ?? '';
        } while (next);

        return tuples;
    }

    private async call<T>(path: string, body?: object): Promise<T> {
        const response = await fetch(`${this.environment.ketoReadUrl}${path}`, {
            ...(body && {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(body),
            }),
            signal: AbortSignal.timeout(5000),
        }).catch((cause: unknown) => {
            throw Object.assign(unavailable('Keto'), { cause });
        });

        if (!response.ok) {
            throw Object.assign(unavailable('Keto'), { response });
        }

        return (await response.json()) as T;
    }

    private async ask(userId: string): Promise<ReadonlySet<Permission>> {
        const application = this.environment.ketoApplication;
        // Keto takes 10 in one call, by default. We have less
        const tuples = PERMISSIONS.map(({ area, check }) => ({
            namespace: area ? 'Resource' : 'Application',
            object: area ? `${application}/${area}` : application,
            relation: check,
            subject_id: userId,
        }));
        const { results = [] } = await this.call<{ results?: { allowed?: boolean }[] }>(
            '/relation-tuples/batch/check',
            { tuples },
        );
        const allowed = PERMISSIONS.flatMap(({ permission }, index) =>
            results[index]?.allowed === true ? permission : [],
        );

        if (allowed.includes('configure')) {
            return new Set(PERMISSIONS.map(({ permission }) => permission));
        }

        // It is the door: taking it away takes everything away
        return new Set(allowed.includes('use') ? allowed : []);
    }
}
