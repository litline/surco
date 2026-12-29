import { randomUUID } from 'node:crypto';

import type { Folder, FolderRule, Tag, VitralFile } from '@litline/vitral';

import { VitralService } from '../src/server/vitral/services/vitral.service';

type StoredFile = VitralFile & { done: boolean };
type Answer = { status?: number; body?: unknown };

const fail = (status: number, code: string): Answer => ({ status, body: { code, message: code, reason: code } });

/**
 * A Vitral in the memory of the test, with its rules: what is in a folder, in the trash or halfway. It is on the other
 * side of `fetch`, so our client is the real one
 */
export function getVitral() {
    const tags = new Map<number, Tag>();
    const folders = new Map<string, Folder>();
    const files = new Map<string, StoredFile>();
    const requests: { method: string; path: string; person: string | null; body: unknown }[] = [];
    let ids = 0;
    /** Paths that fail, how many times, and how */
    const broken: { path: RegExp; times: number; answer: Answer | Error }[] = [];

    const matches = (rule: FolderRule, { tagIds }: VitralFile) => {
        const has = (item: { tag: number } | { folder: string }) => 'tag' in item && tagIds.includes(item.tag);

        return rule.all.every(({ any }) => any.some(has)) && !rule.none.some(has);
    };
    const isIn = (folder: Folder | undefined, file: VitralFile): boolean =>
        !!folder && matches(folder.rule, file) && (!folder.parentId || isIn(folders.get(folder.parentId), file));
    const seen = () => [...files.values()].filter(({ done, trashedAt }) => done && !trashedAt);
    const count = (folder: Folder) => ({ ...folder, files: seen().filter((file) => isIn(folder, file)).length });
    const show = ({ done: _done, ...file }: StoredFile): VitralFile => file;
    const list = (query: URLSearchParams): StoredFile[] => {
        const place = query.get('in');
        const folder = query.get('folder');

        if (place === 'trash') {
            return [...files.values()].filter(({ trashedAt }) => !!trashedAt);
        }

        const ready = seen().filter((file) => file.ready !== (place === 'drafts'));

        return folder ? ready.filter((file) => isIn(folders.get(folder), file)) : ready;
    };
    const mark = (wanted: string[], trashed: boolean): Answer => {
        const found = wanted.map((id) => files.get(id)).filter((file) => file?.done && !!file.trashedAt !== trashed);

        found.forEach((file) => (file!.trashedAt = trashed ? new Date().toISOString() : undefined));

        return found.length ? { status: 204 } : fail(404, 'NOT_FOUND');
    };

    const routes: [string, RegExp, (body: any, id: string, query: URLSearchParams) => Answer][] = [
        [
            'GET',
            /^\/api\/tags$/,
            () => ({
                body: [...tags.values()].map((tag) => ({
                    ...tag,
                    files: seen().filter(({ tagIds }) => tagIds.includes(tag.id)).length,
                })),
            }),
        ],
        [
            'POST',
            /^\/api\/tags$/,
            ({ name }) => {
                if ([...tags.values()].some((tag) => tag.name.toLowerCase() === name.toLowerCase())) {
                    return fail(409, 'TAG_EXISTS');
                }

                if ([...name].length > 64) {
                    return fail(400, 'BAD_REQUEST');
                }

                ids += 1;
                tags.set(ids, { id: ids, name, files: 0 });

                return { status: 201, body: tags.get(ids) };
            },
        ],
        [
            'PATCH',
            /^\/api\/tags\/(.+)$/,
            ({ name }, id) => {
                tags.get(Number(id))!.name = name;

                return { status: 204 };
            },
        ],
        [
            'DELETE',
            /^\/api\/tags\/(.+)$/,
            (_body, id) => {
                const used = JSON.stringify([...folders.values()].map(({ rule }) => rule)).includes(`{"tag":${id}}`);

                if (used) {
                    return fail(409, 'TAG_IN_USE');
                }

                files.forEach((file) => (file.tagIds = file.tagIds.filter((tag) => tag !== Number(id))));

                return tags.delete(Number(id)) ? { status: 204 } : fail(404, 'NOT_FOUND');
            },
        ],
        ['GET', /^\/api\/folders$/, () => ({ body: { folders: [...folders.values()].map(count) } })],
        [
            'POST',
            /^\/api\/folders$/,
            (folder) => {
                const id = randomUUID();
                folders.set(id, { ...folder, id, files: 0 });

                return { status: 201, body: count(folders.get(id)!) };
            },
        ],
        [
            'PATCH',
            /^\/api\/folders\/(.+)$/,
            (changes, id) => {
                folders.set(id, { ...folders.get(id)!, ...changes });

                return { status: 204 };
            },
        ],
        [
            'DELETE',
            /^\/api\/folders\/(.+)$/,
            (_body, id) => (folders.delete(id) ? { status: 204 } : fail(404, 'NOT_FOUND')),
        ],
        [
            'GET',
            /^\/api\/files$/,
            (_body, _id, query) => {
                const start = Number(query.get('after') ?? 0);
                // Few in each page, so there is more than one
                const found = list(query);

                return {
                    body: {
                        data: found.slice(start, start + 2).map(show),
                        ...(found.length > start + 2 && { next: `${start + 2}` }),
                    },
                };
            },
        ],
        [
            'POST',
            /^\/api\/files\/search$/,
            ({ rule, after = '0' }) => {
                const start = Number(after);
                const found = seen().filter((file) => file.ready && matches(rule, file));

                return {
                    body: {
                        data: found.slice(start, start + 2).map(show),
                        ...(found.length > start + 2 && { next: `${start + 2}` }),
                    },
                };
            },
        ],
        [
            'POST',
            /^\/api\/files\/(.+)\/download$/,
            (_body, id, query) => {
                const file = files.get(id);

                return file?.done && !file.trashedAt
                    ? {
                          body: {
                              file: show(file),
                              partSize: Number(query.get('partSize')),
                              token: `for ${id}`,
                              expiresAt: 'later',
                          },
                      }
                    : fail(404, 'NOT_FOUND');
            },
        ],
        ['GET', /^\/api\/quota$/, () => ({ body: { limit: 1000, used: 300, free: 700, maxFile: null } })],
        [
            'PATCH',
            /^\/api\/files$/,
            ({ ids: wanted, name, addTags = [], removeTags = [] }) => {
                if (addTags.some((id: number) => !tags.has(id))) {
                    return fail(404, 'NOT_FOUND');
                }

                const found = wanted.map((id: string) => files.get(id)).filter((file?: StoredFile) => file && !file.trashedAt);

                found.forEach((file: StoredFile) => {
                    file.name = name ?? file.name;
                    file.ready = true;
                    file.tagIds = [...new Set([...file.tagIds, ...addTags])].filter((id) => !removeTags.includes(id));
                });

                return found.length ? { status: 204 } : fail(404, 'NOT_FOUND');
            },
        ],
        ['POST', /^\/api\/trash$/, ({ ids: wanted }) => mark(wanted, true)],
        ['POST', /^\/api\/trash\/restore$/, ({ ids: wanted }) => mark(wanted, false)],
        [
            'GET',
            /^\/api\/uploads$/,
            () => ({ body: [...files.values()].filter(({ done }) => !done).map(({ id }) => ({ id })) }),
        ],
        [
            'POST',
            /^\/api\/uploads$/,
            ({ name, path = '', size, type = '', modifiedAt, metadata = {} }) => {
                const half = [...files.values()].find((one) => !one.done && one.name === name && one.path === path);
                const id = half?.id ?? randomUUID();

                files.set(id, {
                    ...{ id, name, path, size, type, modifiedAt, metadata, description: '', tagIds: [], ready: false },
                    ...{ hasLocation: false, createdAt: new Date().toISOString(), done: false },
                });

                return {
                    status: 201,
                    body: { id, name, size, partSize: 16, parts: [], token: `for ${id}`, expiresAt: 'later', path },
                };
            },
        ],
        [
            'POST',
            /^\/api\/uploads\/(.+)\/complete$/,
            (_body, id) => {
                const file = files.get(id);

                if (!file) {
                    return fail(404, 'NOT_FOUND');
                }

                file.done = true;

                return { body: show(file) };
            },
        ],
        [
            'DELETE',
            /^\/api\/uploads\/(.+)$/,
            (_body, id) => (files.delete(id) ? { status: 204 } : fail(404, 'NOT_FOUND')),
        ],
        [
            'POST',
            /^\/api\/connections\/node$/,
            ({ endpoint }) => ({ body: { id: 'node', addresses: [], relays: [], ticket: `for ${endpoint}` } }),
        ],
        ['GET', /^\/api\/connections$/, () => ({ body: { stunUrls: ['stun:one'] } })],
        ['POST', /^\/api\/connections$/, ({ sdp }) => ({ body: { sdp: `answer to ${sdp}` } })],
    ];

    const answer = async (input: Request | string, init?: RequestInit) => {
        const request = new Request(input, init);
        const { pathname, searchParams } = new URL(request.url);
        const text = await request.text();
        const body = text && JSON.parse(text);
        const wrong = broken.find(({ path, times }) => times > 0 && path.test(`${request.method} ${pathname}`));

        requests.push({ method: request.method, path: pathname, person: request.headers.get('on-behalf-of'), body });

        if (wrong) {
            wrong.times -= 1;
        }

        if (wrong?.answer instanceof Error) {
            throw wrong.answer;
        }

        const route = routes.find(([method, path]) => method === request.method && path.test(pathname))!;
        const { status = 200, body: said } =
            wrong?.answer ?? route[2](body, route[1].exec(pathname)![1] ?? '', searchParams);

        return new Response(said === undefined ? null : JSON.stringify(said), { status });
    };
    const namesOf = (file: VitralFile) => file.tagIds.map((id) => tags.get(id)!.name).sort();
    const fetch = vi.fn(answer);
    const tokenService = { get: vi.fn(async () => 'token'), forget: vi.fn() };

    vi.stubGlobal('fetch', fetch);

    return {
        service: new VitralService({ vitralUrl: 'http://vitral' }, tokenService),
        tokenService,
        files,
        folders,
        tags,
        requests,
        /** The next calls to these paths (`PATCH /api/files`) fail like this */
        fail: (path: RegExp, answer: Answer | Error = new TypeError('fetch failed'), times = 1) =>
            broken.push({ path, times, answer }),
        mend: () => broken.splice(0),
        /** Names of the tags of a file. Without the id of the artists, unless `whole` */
        tagsOf: (id: string, whole = false) =>
            namesOf(files.get(id)!).map((name) => (whole ? name : name.replace(/^((?:album-)?artist:)[0-9a-f-]{36}-/, '$1'))),
        /** What there is in each folder, by its whole path. Without the piece of id of the artists, unless `whole` */
        tree: (whole = false) => {
            const nameOf = ({ name }: Folder) => (whole ? name : name.replace(/ ~[0-9a-f]{6}$/, ''));
            const pathOf = (folder: Folder): string =>
                folder.parentId ? `${pathOf(folders.get(folder.parentId)!)}/${nameOf(folder)}` : nameOf(folder);

            return Object.fromEntries(
                [...folders.values()].map((folder) => [
                    pathOf(folder),
                    seen()
                        .filter((file) => isIn(folder, file))
                        .map(({ name }) => name)
                        .sort(),
                ]),
            );
        },
    };
}
