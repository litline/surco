/**
 * Prepares the profiles of Surco in Keto and gives one to an account. Only for the first one: the rest is done in Surco,
 * in Administration. It can be run again: it only writes what is missing.
 *
 *   npm run grant-access -- <email or username> [listener|curator|uploader|admin]     without saying it, admin
 *   npm run grant-access                                                     only the profiles
 *
 * A profile is `Role:surco/<name>`. What it gives is in `Application:surco` (enter, invite, administrate) and in
 * `Resource:surco/<area>` (docs/diseno.md, "Entrar y permisos").
 *
 * It uses the private APIs of Kratos and Keto: locally the ones of Bia, and in the cluster through
 * `kubectl port-forward`.
 */
const {
    KRATOS_ADMIN_URL = 'http://localhost:4434',
    KETO_READ_URL = 'http://localhost:4466',
    KETO_WRITE_URL = 'http://localhost:4467',
    KETO_APPLICATION: application = 'surco',
} = process.env;

/** They are only a start: they can be changed and deleted, and there can be more */
const PROFILES = {
    listener: {},
    curator: { manage: ['catalog'] },
    uploader: { manage: ['catalog', 'uploads'] },
    admin: { configure: true },
};

const [identifier, chosen = 'admin'] = process.argv.slice(2);

if (!(chosen in PROFILES)) {
    console.error(`The profile is one of these: ${Object.keys(PROFILES).join(', ')}`);
    process.exit(1);
}

async function call(url, body) {
    const response = await fetch(url, {
        method: body ? 'PATCH' : 'GET',
        headers: { 'content-type': 'application/json' },
        body: body && JSON.stringify(body),
    });

    if (!response.ok) {
        throw new Error(`${url}: ${response.status} ${await response.text()}`);
    }

    return response.status === 204 ? undefined : response.json();
}

async function listAll(namespace) {
    const tuples = [];
    let page = '';

    do {
        const query = new URLSearchParams({ namespace, page_size: '500', page_token: page });
        const { relation_tuples = [], next_page_token } = await call(`${KETO_READ_URL}/relation-tuples?${query}`);

        tuples.push(...relation_tuples);
        page = next_page_token;
    } while (page);

    return tuples;
}

const profileRole = (name) => `${application}/${name}`;
const same = ({ namespace, object, relation, subject_id, subject_set: set }) =>
    JSON.stringify([namespace, object, relation, subject_id ?? [set.namespace, set.object, set.relation ?? '']]);

function gives(name) {
    const { configure, manage = [] } = PROFILES[name];
    const role = { namespace: 'Role', object: profileRole(name), relation: '' };
    const app = (permission) => ({
        namespace: 'Application',
        object: application,
        relation: `app.${permission}`,
        subject_set: role,
    });

    return [
        app('use'),
        ...(configure ? [app('configure')] : []),
        ...manage.map((area) => ({
            namespace: 'Resource',
            object: `${application}/${area}`,
            relation: 'editors_role',
            subject_set: role,
        })),
    ];
}

let identity;

if (identifier) {
    const params = new URLSearchParams({ credentials_identifier: identifier });
    const identities = await call(`${KRATOS_ADMIN_URL}/admin/identities?${params}`);

    if (identities.length !== 1) {
        console.error(`There is no account "${identifier}". Create it at Bia, in /registration`);
        process.exit(1);
    }

    identity = identities[0].id;
}

const all = (await Promise.all(['Application', 'Resource', 'Role'].map(listAll))).flat();
// The ones that somebody has deleted on purpose do not come back
const first = !all.some(({ subject_set: set }) => set?.namespace === 'Role' && set.object.startsWith(profileRole('')));
const wanted = [
    ...(first ? Object.keys(PROFILES) : [chosen]).flatMap(gives),
    ...(identity
        ? [{ namespace: 'Role', object: profileRole(chosen), relation: 'members_user', subject_id: identity }]
        : []),
];
const there = new Set(all.map(same));
const missing = wanted.filter((tuple) => !there.has(same(tuple)));

// All or nothing: nobody is left out in the middle
if (missing.length) {
    await call(
        `${KETO_WRITE_URL}/admin/relation-tuples`,
        missing.map((tuple) => ({ action: 'insert', relation_tuple: tuple })),
    );
}

console.log(`Keto: ${missing.length} added`);

if (identifier) {
    console.log(`${identifier} has now the profile "${chosen}" of ${application}`);
}
