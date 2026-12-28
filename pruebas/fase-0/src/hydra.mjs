import { createRemoteJWKSet, jwtVerify, SignJWT, generateKeyPair } from 'jose';
const [pub, adm] = ['http://localhost:14444', 'http://localhost:14445'];
for (let i = 0; i < 60; i++) { if (await fetch(`${pub}/health/ready`).then((r) => r.ok, () => false)) break; await new Promise((r) => setTimeout(r, 250)); }
const crea = async (name, extra) => (await fetch(`${adm}/admin/clients`, { method: 'POST', body: JSON.stringify({ client_name: name, grant_types: ['client_credentials'], token_endpoint_auth_method: 'client_secret_basic', audience: ['vitral'], scope: 'files', ...extra }) })).json();
const pide = async (c) => (await (await fetch(`${pub}/oauth2/token`, { method: 'POST', headers: { authorization: 'Basic ' + Buffer.from(`${c.client_id}:${c.client_secret}`).toString('base64') }, body: new URLSearchParams({ grant_type: 'client_credentials', audience: 'vitral', scope: 'files' }) })).json()).access_token;
const surco = await crea('surco', { access_token_strategy: 'jwt' });
const otro = await crea('otro', { access_token_strategy: 'jwt', audience: ['otra-cosa'] });
const opaco = await crea('opaco', {});
const corto = await crea('corto', { access_token_strategy: 'jwt', client_credentials_grant_access_token_lifespan: '1s' });
// Lo que haría Vitral: solo el puerto público
const jwks = createRemoteJWKSet(new URL(`${pub}/.well-known/jwks.json`));
const mira = async (t, kid) => { try { const { payload, protectedHeader } = await jwtVerify(t, jwks, { issuer: `${pub}/`, audience: 'vitral', algorithms: ['RS256'], clockTolerance: 0 }); return payload.client_id === surco.client_id ? { vale: true, payload: { ...payload, client_id: '<surco>', sub: payload.sub === surco.client_id ? '<surco>' : payload.sub }, alg: protectedHeader.alg } : 'firma buena, pero no es Surco'; } catch (e) { return e.code ?? String(e); } };
const t = await pide(surco); console.log('surco', JSON.stringify(await mira(t)), 'minutos', (JSON.parse(Buffer.from(t.split('.')[1], 'base64url')).exp - Date.now() / 1000) / 60 | 0);
const o = await pide(otro); console.log('otro cliente (pide audiencia ajena):', o ? await mira(o) : 'Hydra no le da token');
const [h, p, s] = t.split('.'); const cambiado = JSON.parse(Buffer.from(p, 'base64url')); cambiado.exp += 9999;
console.log('retocado:', await mira([h, Buffer.from(JSON.stringify(cambiado)).toString('base64url'), s].join('.')));
const { privateKey } = await generateKeyPair('RS256');
console.log('firmado por otro:', await mira(await new SignJWT({ client_id: surco.client_id }).setProtectedHeader({ alg: 'RS256', kid: JSON.parse(Buffer.from(t.split('.')[0], 'base64url')).kid }).setIssuer(`${pub}/`).setAudience('vitral').setExpirationTime('1h').sign(privateKey)));
console.log('sin firma:', await mira([Buffer.from('{"alg":"none"}').toString('base64url'), p, ''].join('.')));
const op = await pide(opaco); console.log('opaco (como los demás clientes de hoy):', op.split('.').length, 'trozos,', await mira(op));
const ajeno = await crea('ajeno', { access_token_strategy: 'jwt' }); console.log('otro cliente con audiencia vitral:', await mira(await pide(ajeno)));
const c = await pide(corto); await new Promise((r) => setTimeout(r, 2100)); console.log('caducado:', await mira(c));
const n = 300, ini = performance.now(); for (let i = 0; i < n; i++) await mira(t); console.log('comprobarlo cuesta', ((performance.now() - ini) / n).toFixed(2), 'ms');
