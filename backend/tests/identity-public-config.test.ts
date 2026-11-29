import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {createApp} from '../src/app.ts';
import {readConfig} from '../src/config.ts';
import {providerFixture} from './identity-provider-fixture.ts';

const bootstrapEmail='admin@example.test',serviceRoleKey='fixture-service-key',password='PUB01-Fixture-Password-918!';

test('anonymous auth config only exposes the bootstrap address while initialization is required',async()=>{
  const provider=await providerFixture(),bootstrapToken=randomUUID();
  const config={...await readConfig(),legacyModeling:{mode:'writable' as const},workspaceId:'test-public-config-'+randomUUID(),webOrigin:'http://127.0.0.1:3103',auth:{url:provider.url,anonKey:'fixture-anon-key',serviceRoleKey,bootstrapEmail,bootstrapTokenHash:createHash('sha256').update(bootstrapToken).digest('hex')}};
  const app=await createApp(config),server=app.getHttpAdapter().getInstance();
  // The host proxy injects the host token; the browser itself is anonymous because it carries no account cookie.
  const readPublicConfig=()=>server.inject({method:'GET',url:'/api/auth/config',headers:{authorization:'Bearer '+config.apiToken}});
  try {
    const pending=await readPublicConfig();
    assert.equal(pending.statusCode,200);
    assert.deepEqual(pending.json(),{mode:'account',bootstrapRequired:true,bootstrapEmail});
    assert.equal(pending.body.includes(serviceRoleKey),false);
    const initialized=await server.inject({method:'POST',url:'/api/auth/initialize',payload:{email:bootstrapEmail,password,bootstrapToken},headers:{authorization:'Bearer '+config.apiToken,origin:config.webOrigin}});
    assert.equal(initialized.statusCode,200,initialized.body);
    assert.equal(initialized.json().user.principalId,config.operatorId);
    const settled=await readPublicConfig();
    assert.equal(settled.statusCode,200);
    assert.deepEqual(settled.json(),{mode:'account',bootstrapRequired:false});
    assert.equal(Object.hasOwn(settled.json(),'bootstrapEmail'),false);
    assert.equal(settled.body.includes(bootstrapEmail),false);
    assert.equal(settled.body.toLowerCase().includes('bootstrapemail'),false);
  } finally {
    await app.close();
    await provider.close();
    const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
    try {
      assert.match(config.workspaceId,/^test-public-config-/);
      await admin.begin(async tx=>{
        for(const table of ['metaontoos_identity.sessions','metaontoos_identity.accounts','metaontoos_shared.secrets','metaontoos_shared.history'])await tx`delete from ${tx(table)} where workspace_id=${config.workspaceId}`;
        await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;
      });
    } finally {
      await admin.end();
    }
  }
});
