import { inject, injectable } from 'inversify';

import { Permission } from '../../../package';

import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { unavailable } from '../../crosscutting/common/errors/http-error';

import { PERMISSIONS } from '../consts/permissions.const';
import { IAccessService } from '../interfaces/access.service.interface';

/** How long a permission is remembered. Taking it away takes this much to be noticed */
const MEMORY = 30_000;

/**
 * Permissions, which live in Keto: `Application:surco` for the ones of all of it, and `Resource:surco/<area>` for each
 * part. We only read them: they are changed in Bia, with the session of who does it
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

    private async ask(userId: string): Promise<ReadonlySet<Permission>> {
        const { ketoApplication: application, ketoReadUrl } = this.environment;
        // Keto takes 10 in one call, by default. We have less
        const tuples = PERMISSIONS.map(({ area, check }) => ({
            namespace: area ? 'Resource' : 'Application',
            object: area ? `${application}/${area}` : application,
            relation: check,
            subject_id: userId,
        }));
        const response = await fetch(`${ketoReadUrl}/relation-tuples/batch/check`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ tuples }),
            signal: AbortSignal.timeout(5000),
        }).catch((cause: unknown) => {
            throw Object.assign(unavailable('Keto'), { cause });
        });

        if (!response.ok) {
            throw Object.assign(unavailable('Keto'), { response });
        }

        const { results = [] } = (await response.json()) as { results?: { allowed?: boolean }[] };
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
