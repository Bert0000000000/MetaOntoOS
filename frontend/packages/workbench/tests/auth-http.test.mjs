import test from 'node:test';
import assert from 'node:assert/strict';
const impl = await import('../src/services/http-auth-service.ts').catch(() => ({}));
const session = { user: { id: 'auth-1', email: 'alice@example.test', principalId: 'person-1', label: 'Alice' }, expiresAt: '2026-10-15T12:00:00.000Z' };
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });

test('bootstrap exchange projects server authorization and keeps initialization free of browser-held proof',async()=>{
  const requests=[];
  const service=impl.createHttpAuthService({fetch:async(url,options)=>{requests.push({url,options});return url.endsWith('/config')?json({mode:'account',bootstrapRequired:true,bootstrapEmail:'admin@example.test',bootstrapAuthorized:true}):url.endsWith('/initialize')?json(session):json({ok:true});}});
  assert.equal(typeof service.authorizeBootstrap,'function');
  await service.authorizeBootstrap({bootstrapToken:'owned-bootstrap-fixture'});
  assert.equal((await service.config()).bootstrapAuthorized,true);
  await service.initialize({email:'admin@example.test',password:'Fixture-Only-Password-1!'});
  assert.deepEqual(JSON.parse(requests.find(item=>item.url.endsWith('/initialize')).options.body),{email:'admin@example.test',password:'Fixture-Only-Password-1!'});
  assert.equal(requests[0].options.credentials,'same-origin');
});

test('account login uses only same-origin JSON and projects a token-free session', async () => {
  assert.equal(typeof impl.createHttpAuthService, 'function', 'same-origin account client is missing');
  let request;
  const service = impl.createHttpAuthService({ fetch: async (url, options) => { request = { url, options }; return json({ ...session, access_token: 'provider-access-fixture', refresh_token: 'provider-refresh-fixture' }); } });
  assert.deepEqual(await service.login({ email: 'alice@example.test', password: 'Fixture-only-123!' }), session);
  assert.equal(request.url, '/metaontoos-platform/auth/login');
  assert.equal(request.options.credentials, 'same-origin');
  assert.equal(request.options.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(request.options.body), { email: 'alice@example.test', password: 'Fixture-only-123!' });
  assert.equal(Object.hasOwn(request.options.headers, 'Authorization'), false);
});

test('account config explicitly permits preview and session restore never accepts malformed identity', async () => {
  assert.equal(typeof impl.createHttpAuthService, 'function');
  assert.deepEqual(await impl.createHttpAuthService({ fetch: async () => json({ mode: 'preview' }) }).config(), { mode: 'preview' });
  assert.deepEqual(await impl.createHttpAuthService({ fetch: async () => json({ mode: 'account', bootstrapRequired: true, bootstrapEmail: 'admin@metaontoos.com' }) }).config(), { mode: 'account', bootstrapRequired: true, bootstrapEmail: 'admin@metaontoos.com' });
  await assert.rejects(impl.createHttpAuthService({ fetch: async () => json({ mode: 'unknown' }) }).config(), /响应/);
  assert.equal(await impl.createHttpAuthService({ fetch: async () => json({ code: 'UNAUTHORIZED' }, 401) }).session(), null);
  await assert.rejects(impl.createHttpAuthService({ fetch: async () => json({ user: { label: 'Alice' } }) }).session(), /响应/);
});

test('login errors give actionable safe messages without echoing an untrusted response', async () => {
  assert.equal(typeof impl.createHttpAuthService, 'function');
  for (const [code, status, message] of [['INVALID_CREDENTIALS', 401, /邮箱或密码/], ['RATE_LIMITED', 429, /频繁/], ['WEAK_PASSWORD', 400, /12/]]) {
    const service = impl.createHttpAuthService({ fetch: async () => json({ code, message: 'private-password-fixture' }, status) });
    await assert.rejects(service.login({ email: 'alice@example.test', password: 'Fixture-only-123!' }), error => message.test(error.message) && !error.message.includes('private-password-fixture'));
  }
});

test('an invalid bootstrap entrance gives an initialization-specific safe recovery message', async () => {
  const service = impl.createHttpAuthService({ fetch: async () => json({ code: 'FORBIDDEN', message: 'provider-secret-fixture' }, 403) });
  await assert.rejects(service.initialize({ email: 'admin@metaontoos.com', password: 'Fixture-only-123!', bootstrapToken: 'fixture-initializer' }), error => /初始化入口/.test(error.message) && !error.message.includes('provider-secret-fixture'));
});

test('uncertain account creation reads back the binding before retry can expose an existing account', async () => {
  assert.equal(typeof impl.createHttpAuthService, 'function');
  const account = { id: 'auth-2', principalId: 'person-2', email: 'bob@example.test' };
  const requests = [];
  const service = impl.createHttpAuthService({ fetch: async (url, options) => { requests.push({ url, options }); if (options.method === 'POST') throw new TypeError('network lost after commit'); return json({ accounts: [account] }); } });
  assert.deepEqual(await service.createAccount({ principalId: 'person-2', email: 'BOB@example.test', password: 'Fixture-only-123!' }), account);
  assert.deepEqual(requests.map(item => item.options.method), ['POST', 'GET']);
  assert.equal(requests[1].options.body, undefined);
});

test('unconfirmed create failure never repeats the password mutation and distinguishes permission loss', async () => {
  assert.equal(typeof impl.createHttpAuthService, 'function');
  let writes = 0;
  const service = impl.createHttpAuthService({ fetch: async (_url, options) => { if (options.method === 'POST') { writes++; return json({}, 503); } return json({ accounts: [] }); } });
  await assert.rejects(service.createAccount({ principalId: 'person-2', email: 'bob@example.test', password: 'Fixture-only-123!' }), /确认|读回/);
  assert.equal(writes, 1);
  const forbidden = impl.createHttpAuthService({ fetch: async () => json({ code: 'FORBIDDEN' }, 403) });
  await assert.rejects(forbidden.accounts(), error => error.status === 403 && /权限/.test(error.message));
});
