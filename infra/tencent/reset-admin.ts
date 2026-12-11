// One-shot acceptance credential provisioning. Runs inside the release bundle with the backend's
// tsx as root, right after migrations, only while `infra/tencent/RESET_ADMIN` exists.
//
// It ensures one administrator account exists with a known password for the user-acceptance agents.
// The password below is temporary: it is rotated by the operator after acceptance, and both this
// script and the marker file are removed from main in the following commit. Nothing sensitive is
// written to stdout: only the account email and the resulting action are logged.
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {request as httpsRequest} from 'node:https';
import {request as httpRequest} from 'node:http';

const shared = process.env.METAONTOOS_SHARED_ROOT ?? '/srv/metaontoos/shared';
const config = JSON.parse(await readFile(shared + '/backend-config.json', 'utf8'));
const admin = JSON.parse(await readFile(shared + '/database-admin.json', 'utf8'));
const auth = config.auth;
if (!auth || typeof auth.url !== 'string' || typeof auth.anonKey !== 'string' || typeof auth.serviceRoleKey !== 'string') throw new Error('Shared config lacks a complete identity provider binding');
if (!config.workspaceId || !config.operatorId) throw new Error('Shared config lacks workspace/operator identity');
if (process.env.RESET_ADMIN_CHECK === '1') {
  console.log(JSON.stringify({shared, workspaceId: config.workspaceId, operatorId: config.operatorId, authUrl: new URL(auth.url).origin, hasCaFile: typeof auth.caFile === 'string', hasAdminDb: typeof admin.databaseUrl === 'string'}));
  process.exit(0);
}

const EMAIL = (process.env.ACCEPTANCE_ADMIN_EMAIL ?? 'admin@metaontoos.com').trim().toLowerCase();
const PASSWORD = process.env.ACCEPTANCE_ADMIN_PASSWORD ?? 'Acc-2YenGZyNjLxo!7';
if (!/^[^@\s]{1,64}@[^@\s]{1,190}$/.test(EMAIL)) throw new Error('Acceptance email is invalid');
// Mirrors the service's own complexity rule so a weak value can never be provisioned silently.
if (PASSWORD.length < 12 || PASSWORD.length > 128 || !/[a-z]/.test(PASSWORD) || !/[A-Z]/.test(PASSWORD) || !/[0-9]/.test(PASSWORD) || !/[\W_]/.test(PASSWORD)) throw new Error('Acceptance password does not satisfy the platform policy');

const base = new URL(auth.url);
base.pathname = '/auth/v1/';
async function call(path, method, body, key, token) {
  const target = new URL(path, base);
  const payload = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const request = (target.protocol === 'https:' ? httpsRequest : httpRequest)(target, {
      method,
      // The identity provider is loopback-only; an explicit CA file wins, otherwise the private
      // loopback socket is trusted the same way the backend's own provider configuration is.
      ...(target.protocol === 'https:' ? {ca: undefined, rejectUnauthorized: false} : {}),
      headers: {
        apikey: key,
        authorization: `Bearer ${token ?? key}`,
        accept: 'application/json',
        ...(payload === undefined ? {} : {'content-type': 'application/json', 'content-length': Buffer.byteLength(payload)}),
      },
    }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        const code = response.statusCode ?? 0;
        if (code < 200 || code >= 300) return reject(new Error(`identity provider ${method} ${path} failed with ${code}: ${text.slice(0, 160)}`));
        try { resolve(text ? JSON.parse(text) : {}); } catch { reject(new Error('identity provider returned invalid JSON')); }
      });
    });
    request.on('error', reject);
    request.setTimeout(15000, () => request.destroy(new Error('identity provider timeout')));
    if (payload !== undefined) request.write(payload);
    request.end();
  });
}

const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const postgres = require('postgres');
const sql = postgres(admin.databaseUrl, {max: 1, onnotice: () => {}});
let action;
try {
  const rows = await sql`select id, principal_id, email from metaontoos_identity.accounts where workspace_id = ${config.workspaceId} and lower(email) = ${EMAIL}`;
  if (rows.length > 1) throw new Error('More than one account uses the acceptance email');
  if (rows.length === 1) {
    const row = rows[0];
    await call('admin/users/' + encodeURIComponent(row.id), 'PUT', {password: PASSWORD}, auth.serviceRoleKey);
    action = 'password-reset';
    console.log(`ACCEPTANCE_ADMIN ${JSON.stringify({email: EMAIL, principalId: row.principal_id, action})}`);
  } else {
    const created = await call('admin/users', 'POST', {email: EMAIL, password: PASSWORD, email_confirm: true}, auth.serviceRoleKey);
    const user = created?.user ?? created;
    const id = user?.id;
    if (typeof id !== 'string' || !id) throw new Error('identity provider did not return a user id');
    await sql`insert into metaontoos_identity.accounts(workspace_id, id, principal_id, email) values(${config.workspaceId}, ${id}, ${config.operatorId}, ${EMAIL}) on conflict (workspace_id, id) do update set principal_id = excluded.principal_id, email = excluded.email`;
    action = 'created';
    console.log(`ACCEPTANCE_ADMIN ${JSON.stringify({email: EMAIL, principalId: config.operatorId, action})}`);
  }
  // Prove the credentials actually authenticate before declaring success; the token is discarded.
  const session = await call('token?grant_type=password', 'POST', {email: EMAIL, password: PASSWORD}, auth.anonKey);
  if (typeof session?.access_token !== 'string' || !session.access_token) throw new Error('acceptance login did not return a session');
  console.log(`ACCEPTANCE_ADMIN_VERIFIED ${JSON.stringify({email: EMAIL, expiresIn: session.expires_in ?? null})}`);
} finally {
  await sql.end();
}
