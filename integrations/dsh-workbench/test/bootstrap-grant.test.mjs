import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const impl=await import('../src/bootstrap-grant.mjs').catch(()=>({}));
const token='owned-bootstrap-fixture-only',email='admin@example.test',origin='https://platform.example.test';
const config={origin:'http://127.0.0.1:3104',authMode:'account',token:'private-host-transport-fixture-long-enough',bootstrapTokenHash:createHash('sha256').update(token).digest('hex')};
test('bootstrap grant stays server-readable across reloads without exposing its proof in the cookie',()=>{
  assert.equal(typeof impl.issueBootstrapGrant,'function');
  const cookie=impl.issueBootstrapGrant({config,origin,email,token,now:1000000});
  assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Strict/);assert.match(cookie,/Path=\/;/);assert.match(cookie,/Secure/);assert.match(cookie,/Max-Age=600/);assert.doesNotMatch(cookie,/Domain=/);
  assert.equal(cookie.includes(token),false);
  const header=cookie.split(';')[0];
  assert.deepEqual(impl.readBootstrapGrant({config:{...config},origin,cookieHeader:header,now:1000001}),{email,token,expiresAt:1600000});
  assert.equal(impl.readBootstrapGrant({config,origin,cookieHeader:header,now:1600000}),null);
});
test('bootstrap grant refuses forgery, duplicate cookies, another origin, rotated authority and invalid proof',()=>{
  assert.equal(typeof impl.issueBootstrapGrant,'function');
  const cookie=impl.issueBootstrapGrant({config,origin,email,token,now:1000000}).split(';')[0];
  for(const options of [
    {cookieHeader:cookie.slice(0,-1)+(cookie.endsWith('A')?'B':'A')},
    {cookieHeader:cookie+'; '+cookie},
    {cookieHeader:cookie,origin:'https://another.example.test'},
    {cookieHeader:cookie,config:{...config,bootstrapTokenHash:'a'.repeat(64)}},
    {cookieHeader:cookie,config:{...config,token:'rotated-private-host-transport-fixture'}},
  ])assert.equal(impl.readBootstrapGrant({config,origin,now:1000001,...options}),null);
  assert.equal(impl.issueBootstrapGrant({config,origin,email,token:'not-the-proof'}),null);
  assert.equal(impl.issueBootstrapGrant({config:{...config,bootstrapTokenHash:undefined},origin,email,token}),null);
  assert.doesNotMatch(impl.issueBootstrapGrant({config,origin:'http://127.0.0.1:3103',email,token}),/; Secure/);
});
