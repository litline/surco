/**
 * Creates the two OAuth2 clients of Surco in the Ory of Bia (`npm run ory:up` there): the one that people enter with,
 * and the one that Surco enters in Vitral with. It lets the second one in Vitral, which needs its profiles in Keto
 * (`npm run grant-access` there). Only for this machine: in the cluster these are manifests.
 *
 *   npm run dev:setup
 */
const {
    HYDRA_ADMIN_URL = 'http://localhost:4445',
    KETO_READ_URL = 'http://localhost:4466',
    KETO_WRITE_URL = 'http://localhost:4467',
    OAUTH_CLIENT_ID,
    OAUTH_CLIENT_SECRET,
    PUBLIC_URL,
    VITRAL_CLIENT_ID,
    VITRAL_CLIENT_SECRET,
} = process.env;

async function call(url, method = 'GET', body) {
    const response = await fetch(url, {
        method,
        headers: { 'content-type': 'application/json' },
        body: body && JSON.stringify(body),
    });

    // A client that is not there does not have to be deleted
    if (!response.ok && !(method === 'DELETE' && response.status === 404)) {
        throw new Error(`${url}: ${response.status} ${await response.text()}`);
    }

    return response.status === 200 ? response.json() : undefined;
}

async function createClient(client) {
    await call(`${HYDRA_ADMIN_URL}/admin/clients/${client.client_id}`, 'DELETE');
    await call(`${HYDRA_ADMIN_URL}/admin/clients`, 'POST', {
        token_endpoint_auth_method: 'client_secret_basic',
        ...client,
    });
    console.log(`OAuth2 client "${client.client_id}" ready`);
}

await createClient({
    client_id: OAUTH_CLIENT_ID,
    client_secret: OAUTH_CLIENT_SECRET,
    client_name: 'Surco',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    scope: 'openid offline_access email profile',
    redirect_uris: [`${PUBLIC_URL}/auth/callback`],
    post_logout_redirect_uris: [`${PUBLIC_URL}/`],
    skip_consent: true,
    skip_logout_consent: true,
});
await createClient({
    client_id: VITRAL_CLIENT_ID,
    client_secret: VITRAL_CLIENT_SECRET,
    client_name: 'Surco, in Vitral',
    grant_types: ['client_credentials'],
    response_types: [],
    scope: '',
    audience: ['vitral'],
    // So Vitral can check them with the public keys of Hydra
    access_token_strategy: 'jwt',
});

const member = {
    namespace: 'Role',
    object: 'vitral/no-links',
    relation: 'members_user',
    subject_set: { namespace: 'ServiceAccount', object: VITRAL_CLIENT_ID, relation: '' },
};
const { relation_tuples: written } = await call(
    `${KETO_READ_URL}/relation-tuples?${new URLSearchParams({
        namespace: member.namespace,
        object: member.object,
        relation: member.relation,
        ...Object.fromEntries(Object.entries(member.subject_set).map(([name, value]) => [`subject_set.${name}`, value])),
    })}`,
);

// Keto would write it twice
if (!written.length) {
    await call(`${KETO_WRITE_URL}/admin/relation-tuples`, 'PUT', member);
}

console.log(`"${VITRAL_CLIENT_ID}" enters in Vitral`);
