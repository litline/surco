import { inject, injectable } from 'inversify';

import { DatabaseTokens, IDatabaseService } from '../../crosscutting/database';

import { IMemoryService } from '../interfaces/music.service.interface';

/** Nothing of here says what is listened to, or that it is another day: the rankings are this late at most */
const LONGEST = 5 * 60_000;
/** Letters of everything that is remembered, as it is sent. In memory it takes some times more */
const ROOM = 10_000_000;

interface IKnown {
    until: number;
    answer: Promise<unknown>;
    size: number;
}

/**
 * What is the same for everybody is asked to the database once, and not once for each person that looks at it. It is
 * forgotten as soon as something changes, which the database says (`008-catalog-news.ts`)
 */
@injectable()
export class MemoryService implements IMemoryService {
    /** The last ones that somebody asked for, at the end */
    private known = new Map<string, IKnown>();
    private size = 0;

    constructor(@inject(DatabaseTokens.IDatabase) private readonly database: Pick<IDatabaseService, 'listen'>) {}

    public start() {
        return this.database.listen('catalog', () => this.forget());
    }

    public of<T>(name: string, ask: () => Promise<T>): Promise<T> {
        const before = this.known.get(name);

        if (before && before.until > Date.now()) {
            this.known.delete(name);
            this.known.set(name, before);

            return before.answer as Promise<T>;
        }

        const answer = ask();
        const one: IKnown = { until: Date.now() + LONGEST, answer, size: 0 };

        this.drop(name);
        this.known.set(name, one);
        answer.then(
            (value) => this.weigh(name, one, value),
            () => this.known.get(name) === one && this.drop(name),
        );

        return answer;
    }

    /** What is still being asked for is not remembered either: it may be from before the change */
    private forget() {
        this.known = new Map();
        this.size = 0;
    }

    private weigh(name: string, one: IKnown, value: unknown) {
        if (this.known.get(name) !== one) {
            return;
        }

        one.size = JSON.stringify(value instanceof Map ? [...value.values()] : value).length;
        this.size += one.size;

        for (const oldest of this.known.keys()) {
            if (this.size <= ROOM) {
                break;
            }

            this.drop(oldest);
        }
    }

    private drop(name: string) {
        this.size -= this.known.get(name)?.size ?? 0;
        this.known.delete(name);
    }
}
