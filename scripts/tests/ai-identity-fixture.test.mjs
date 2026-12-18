import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {startIdentityProviderFixture} from '../ai-identity-fixture.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = path => readFileSync(resolve(root, path), 'utf8');

test('owned identity fixture enforces loopback-only account creation, password login, refresh and logout', async () => {
  const fixture = await startIdentityProviderFixture();
  try {
    assert.match(fixture.url, /^http:\/\/127\.0\.0\.1:\d+$/);
    const admin = {authorization: 'Bearer fixture-service-role-key-employee-acceptance', apikey: 'fixture-service-role-key-employee-acceptance', 'content-type': 'application/json'};
    const create = body => fetch(fixture.url + '/auth/v1/admin/users', {method: 'POST', headers: admin, body: JSON.stringify(body)});
    const valid = {email: 'owned@example.test', password: 'Owned-Fixture-Password-729!', email_confirm: true};
    const denied = await fetch(fixture.url + '/auth/v1/admin/users', {method: 'POST', headers: {...admin, apikey: 'wrong'}, body: JSON.stringify(valid)});
    assert.equal(denied.status, 401);
    assert.equal((await create({...valid, email_confirm: false})).status, 400);
    const created = await create(valid);
    assert.equal(created.status, 200);
    const account = await created.json();
    assert.equal(account.email, valid.email);
    assert.equal(typeof account.id, 'string');
    assert.equal('password' in account, false);
    assert.equal((await create(valid)).status, 422);

    const token = body => fetch(fixture.url + '/auth/v1/token?grant_type=password', {method: 'POST', headers: {apikey: 'fixture-anon-key-employee-acceptance', 'content-type': 'application/json'}, body: JSON.stringify(body)});
    assert.equal((await token({...valid, password: 'wrong'})).status, 400);
    assert.equal((await fetch(fixture.url + '/auth/v1/token?grant_type=password', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(valid)})).status, 401);
    const login = await token({email: valid.email, password: valid.password});
    assert.equal(login.status, 200);
    const first = await login.json();
    assert.equal(typeof first.access_token, 'string');
    assert.equal(typeof first.refresh_token, 'string');
    assert.equal(first.token_type, 'bearer');
    assert.equal(first.user.id, account.id);
    assert.equal(first.user.email, valid.email);
    assert.equal('password' in first.user, false);

    const user = access => fetch(fixture.url + '/auth/v1/user', {headers: {apikey: 'fixture-anon-key-employee-acceptance', authorization: 'Bearer ' + access}});
    assert.equal((await user('invalid')).status, 401);
    assert.equal((await user(first.access_token)).status, 200);

    const refresh = body => fetch(fixture.url + '/auth/v1/token?grant_type=refresh_token', {method: 'POST', headers: {apikey: 'fixture-anon-key-employee-acceptance', 'content-type': 'application/json'}, body: JSON.stringify(body)});
    const rotated = await refresh({refresh_token: first.refresh_token});
    assert.equal(rotated.status, 200);
    const second = await rotated.json();
    assert.notEqual(second.access_token, first.access_token);
    assert.notEqual(second.refresh_token, first.refresh_token);
    assert.equal((await refresh({refresh_token: first.refresh_token})).status, 400, 'refresh token must be single-use');

    const logout = () => fetch(fixture.url + '/auth/v1/logout', {method: 'POST', headers: {apikey: 'fixture-anon-key-employee-acceptance', authorization: 'Bearer ' + second.access_token}});
    assert.equal((await logout()).status, 204);
    assert.equal((await user(second.access_token)).status, 401);
    assert.equal((await refresh({refresh_token: second.refresh_token})).status, 400);
    assert.equal((await fetch(fixture.url + '/auth/v1/recover', {headers: {apikey: 'fixture-anon-key-employee-acceptance'}})).status, 404, 'fixture must not emulate unrelated provider APIs');
  } finally {
    await fixture.close();
  }
});

test('employee acceptance requires the owned account and published ontology, not no-auth preview fallback', () => {
  const runner = read('scripts/ai-acceptance.mjs');
  const browser = read('integrations/dsh-workbench/scripts/test-ai-employee-browser.mjs');
  const css = read('frontend/packages/workbench/src/features/ai/employees/employee.css');
  const workflow = read('.github/workflows/ci.yml');
  assert.match(runner, /import \{startIdentityProviderFixture\} from '\.\/ai-identity-fixture\.mjs'/);
  assert.match(runner, /mode==='--employees'\)\{identityFixture=await startIdentityProviderFixture\(\)/);
  assert.match(runner, /config\.auth=\{url:identityFixture\.url,anonKey:/);
  assert.match(runner, /seedEmployeeCatalogOntology\(\{[\s\S]*kernel\('\/api\/ontology\/kernel\/commands'/);
  assert.match(runner, /env\.METAONTOOS_EMPLOYEE_ACCOUNT=JSON\.stringify\(\{email:ownerEmail,password:ownerPassword,accountId:account\.id\}\)/);
  assert.match(browser, /Employee acceptance requires the seeded published ontology/);
  assert.match(browser, /Employee acceptance requires the owned real account password/);
  assert.match(browser, /getByLabel\('工作邮箱',\{exact:true\}\)/);
  assert.match(browser, /name:'登录并进入工作台'/);
  assert.match(browser, /auth\/session/);
  assert.doesNotMatch(browser, /进入本地预览/, 'employee gate must not silently return to preview mode');
  assert.match(browser, /Mobile employee detail overflow:/);
  assert.match(css, /\.moo-employee-page \.moo-employee-fields select\{[^}]*overflow:hidden;max-width:100%;text-overflow:ellipsis;white-space:nowrap\}/);
  assert.match(workflow, /METAONTOOS_CI_NEO4J_ORIGIN: http:\/\/127\.0\.0\.1:56643[\s\S]*METAONTOOS_CI_NEO4J_PASSWORD: metaontoos_ci_ephemeral[\s\S]*node scripts\/ai-acceptance\.mjs --employees/);
});
