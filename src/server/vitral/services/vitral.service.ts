import type { Folder, FolderRule, Tag, VitralFile } from '@litline/vitral';
import { VitralApiClient, VitralApiError } from '@litline/vitral';
import { inject, injectable } from 'inversify';

import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { conflict, HTTPError, notFound, unavailable } from '../../crosscutting/common/errors/http-error';

import { ITokenService } from '../interfaces/token.service.interface';
import { IDownload, IFileChange, IFolderWrite, IRule, IVitralService, NewFile } from '../interfaces/vitral.service.interface';
import { VitralTokens } from '../vitral.tokens';

/** The most that Vitral takes, or gives, each time */
const BATCH = 1000;
const PAGE = 200;
/** Pages of a search. Nobody listens to more at once */
const SEARCHED = 5;
/** Of a song: with a slow network it starts to play in a moment, and moves to any place of it */
const SMALL_PART = 64 * 1024;
/** How long a call can take, in ms. Without it, the screens would wait for ever */
const PATIENCE = 30_000;

const keyOf = (name: string) => name.toLowerCase();
const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

/** What Vitral says, for whoever calls us */
function toHTTPError(error: unknown): HTTPError {
    if (error instanceof HTTPError) {
        return error;
    }

    const { status, code = 'CONFLICT', reason = 'Vitral can not do it' } = error as VitralApiError;

    switch (error instanceof VitralApiError && status) {
        case 400:
            return new HTTPError(400, 'BAD_REQUEST', reason);
        case 404:
            return notFound('File');
        case 409:
            return conflict(code, reason);
        // Neither its problems nor our account are something that the user can solve
        default:
            return Object.assign(unavailable('Vitral'), { cause: error });
    }
}

/**
 * Surco is the only one that writes with its account. So the tags and the folders are remembered, and only how many
 * files they have is asked again after a change
 */
@injectable()
export class VitralService implements IVitralService {
    private readonly client: VitralApiClient;
    private tagMemory?: Promise<Map<string, Tag>>;
    private folderMemory?: Promise<Map<string, Folder>>;
    private stale = false;
    /** The end of the line of whoever wants to change tags and folders */
    private last: Promise<unknown> = Promise.resolve();

    constructor(
        @inject(CommonTokens.IEnvironmentService) private readonly environment: Pick<IEnvironmentService, 'vitralUrl'>,
        @inject(VitralTokens.ITokenService) private readonly tokenService: ITokenService,
    ) {
        this.client = new VitralApiClient(environment.vitralUrl, { token: () => tokenService.get() });
    }

    public tags(names: string[]) {
        return this.inLine(async () => {
            const known = await this.knownTags();
            const ids: number[] = [];

            for (const name of names) {
                const tag = known.get(keyOf(name)) ?? (await this.ask(({ tags }) => tags.create({ name })));

                known.set(keyOf(name), tag);
                ids.push(tag.id);
            }

            return ids;
        });
    }

    public async tagsLike(start: string) {
        const known = [...(await this.knownTags()).values()];

        return new Map(known.flatMap(({ id, name }) => (name.startsWith(start) ? [[id, name] as const] : [])));
    }

    public renameTag(from: string, to: string) {
        return this.inLine(async () => {
            const known = await this.knownTags();
            const tag = known.get(keyOf(from));

            if (tag && tag.name !== to) {
                await this.ask(({ tags }) => tags.update(tag.id, { name: to }));
                known.delete(keyOf(from));
                known.set(keyOf(to), { ...tag, name: to });
            }
        });
    }

    public deleteTag(id: number) {
        return this.inLine(async () => {
            try {
                await this.gone(({ tags }) => tags.delete(id));
            } catch (error) {
                if ((error as HTTPError).code === 'TAG_IN_USE') {
                    return false;
                }

                throw error;
            }

            const known = await this.knownTags();

            known.forEach((tag, key) => tag.id === id && known.delete(key));

            return true;
        });
    }

    public async unusedTags() {
        const all = await this.ask(({ tags }) => tags.list());

        return new Map(all.flatMap(({ id, name, files }) => (files ? [] : [[id, name] as const])));
    }

    public async folder({ id, name, parentId = null, rule }: IFolderWrite) {
        const wanted = { name, parentId, rule: await this.toRule(rule) };

        return this.inLine(async () => {
            const known = await this.knownFolders();
            const found =
                known.get(id ?? '') ??
                // It was created, and we did not hear about it
                [...known.values()].find((one) => one.parentId === parentId && keyOf(one.name) === keyOf(name));

            if (!found) {
                const created = await this.ask(({ folders }) => folders.create(wanted));
                known.set(created.id, created);

                return created.id;
            }

            const { name: before, parentId: place, rule: old } = found;

            if (!same({ name: before, parentId: place, rule: old }, wanted)) {
                await this.ask(({ folders }) => folders.update(found.id, wanted));
                known.set(found.id, { ...found, ...wanted });
                this.stale = true;
            }

            return found.id;
        });
    }

    public deleteFolder(id: string) {
        return this.inLine(async () => {
            await this.gone(({ folders }) => folders.delete(id));
            // Its subfolders go away with it
            this.folderMemory = undefined;
        });
    }

    public async counts() {
        if (this.stale) {
            this.stale = false;
            this.folderMemory = undefined;
        }

        return new Map([...(await this.knownFolders()).values()].map(({ id, files }) => [id, files]));
    }

    public async filesIn(folder: string) {
        return (await this.pages({ folder })).map(({ id }) => id);
    }

    public async search({ all, none = [] }: IRule, whole = false) {
        const known = await this.knownTags();
        const items = (names: string[]) =>
            names.flatMap((name) => {
                const tag = known.get(keyOf(name))?.id;

                return tag === undefined ? [] : [{ tag }];
            });
        const groups = all.map((names) => ({ any: items(names) }));

        // Nothing has a tag that does not exist
        if (groups.some(({ any }) => !any.length)) {
            return [];
        }

        const rule = { all: groups, none: items(none) };
        const files: VitralFile[] = [];
        let after: string | undefined;

        for (let page = 0; (whole || page < SEARCHED) && (after || !page); page++) {
            const { data, next } = await this.ask((client) => client.files.search({ rule, after, limit: PAGE }));

            files.push(...data);
            after = next;
        }

        return files.map(({ id }) => id);
    }

    public async change(ids: string[], { name, add: addTags, remove: removeTags }: IFileChange) {
        for (let start = 0; start < ids.length; start += BATCH) {
            const some = ids.slice(start, start + BATCH);

            await this.ask(({ files }) => files.update({ ids: some, name, addTags, removeTags })).catch((error) => {
                // It may be a tag that is not there anymore, instead of the file
                this.tagMemory = undefined;
                throw error;
            });
        }

        this.stale = true;
    }

    public async trash(ids: string[]) {
        if (ids.length) {
            await this.gone(({ trash }) => trash.add(ids));
            this.stale = true;
        }
    }

    public async restore(ids: string[]) {
        if (ids.length) {
            await this.gone(({ trash }) => trash.restore(ids));
            this.stale = true;
        }
    }

    public async inventory() {
        // In this order: what finishes meanwhile is seen twice, instead of never
        const uploads = await this.ask((client) => client.uploads.list());
        const [ready, drafts, trash] = [
            await this.pages({}),
            await this.pages({ in: 'drafts' }),
            await this.pages({ in: 'trash' }),
        ];
        const byId = (files: VitralFile[]) => new Map(files.map((file) => [file.id, file]));

        return { files: byId([...ready, ...drafts]), trash: byId(trash), uploads: new Set(uploads.map(({ id }) => id)) };
    }

    public async createUpload(person: string, file: NewFile) {
        const upload = await this.ask((client) => client.onBehalfOf(person).uploads.create(file));
        const { id, name, size, partSize, parts, token, expiresAt } = upload;

        return { id, name, size, partSize, parts, token, expiresAt };
    }

    public completeUpload(id: string) {
        return this.ask(({ uploads }) => uploads.complete(id));
    }

    public cancelUpload(id: string) {
        return this.gone(({ uploads }) => uploads.cancel(id));
    }

    public async download(person: string, id: string): Promise<IDownload> {
        const { file, partSize, token, expiresAt } = await this.ask((client) =>
            client.onBehalfOf(person).files.download(id, SMALL_PART),
        );

        return { size: file.size, type: file.type, partSize, token, expiresAt, tagIds: file.tagIds };
    }

    public connect(person: string, sdp: string) {
        return this.ask((client) => client.onBehalfOf(person).connections.connect(sdp));
    }

    public node(person: string, endpoint: string) {
        return this.ask((client) => client.onBehalfOf(person).connections.node(endpoint));
    }

    public async stunUrls() {
        return (await this.ask(({ connections }) => connections.settings())).stunUrls;
    }

    /** Without the client: the Vitral that is there may be older than this question */
    public async quota() {
        try {
            const response = await fetch(`${this.environment.vitralUrl}/api/quota`, {
                headers: { authorization: `Bearer ${await this.tokenService.get()}` },
                signal: AbortSignal.timeout(5000),
            });

            if (response.ok) {
                const { limit, free } = (await response.json()) as { limit: number; free: number };

                return { limit, free };
            }
        } catch {
            // It is only to know it: everything else works without it
        }

        return undefined;
    }

    private async toRule({ all, none = [] }: IRule): Promise<FolderRule> {
        const items = async (names: string[]) => (await this.tags(names)).map((tag) => ({ tag }));
        const groups: FolderRule['all'] = [];

        for (const names of all) {
            groups.push({ any: await items(names) });
        }

        return { all: groups, none: await items(none) };
    }

    private knownTags() {
        return (this.tagMemory ??= this.ask(({ tags }) => tags.list()).then(
            (all) => new Map(all.map((tag) => [keyOf(tag.name), tag])),
            (error) => {
                this.tagMemory = undefined;
                throw error;
            },
        ));
    }

    private knownFolders() {
        return (this.folderMemory ??= this.ask(({ folders }) => folders.list()).then(
            ({ folders }) => new Map(folders.map((folder) => [folder.id, folder])),
            (error) => {
                this.folderMemory = undefined;
                throw error;
            },
        ));
    }

    private async pages(query: { folder?: string; in?: 'drafts' | 'trash' }) {
        const files: VitralFile[] = [];
        let after: string | undefined;

        do {
            const page = await this.ask((client) => client.files.list({ ...query, after, limit: PAGE }));

            files.push(...page.data);
            after = page.next;
        } while (after);

        return files;
    }

    /** One after another: two at once would create the same tag */
    private inLine<T>(work: () => Promise<T>): Promise<T> {
        const turn = this.last.then(work);

        this.last = turn.catch((error: HTTPError) => {
            // It is not as we remember it
            if (error.status === 409 || error.status === 404) {
                this.tagMemory = undefined;
                this.folderMemory = undefined;
            }
        });

        return turn;
    }

    /** What is not there anymore, or was already done */
    private async gone(call: (client: VitralApiClient) => Promise<void>) {
        await this.ask(call).catch((error: HTTPError) => {
            if (error.status !== 404) {
                throw error;
            }
        });
    }

    private async ask<T>(call: (client: VitralApiClient) => Promise<T>, again = true): Promise<T> {
        let timer: NodeJS.Timeout | undefined;

        try {
            return await Promise.race([
                call(this.client),
                new Promise<never>((_, reject) => {
                    timer = setTimeout(() => reject(new Error('Vitral takes too long')), PATIENCE);
                }),
            ]);
        } catch (error) {
            // The keys of Hydra changed, or the token was taken away
            if (again && error instanceof VitralApiError && error.status === 401) {
                this.tokenService.forget();

                return this.ask(call, false);
            }

            throw toHTTPError(error);
        } finally {
            clearTimeout(timer);
        }
    }
}
