// Run instead of configure-ci in CI, once against its disposable fresh database.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile,access} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import postgres from 'postgres';

const script=fileURLToPath(new URL('../scripts/configure-ci.mjs',import.meta.url));
const runtimeFile=new URL('../.local/runtime-config.json',import.meta.url);
const adminFile=new URL('../.local/migration-admin.json',import.meta.url);
const bootstrap=()=>spawnSync(process.execPath,[script],{encoding:'utf8',timeout:60000});

test('fresh CI bootstrap emits a restricted config that persists employee drafts and versions',async()=>{
  assert.equal(process.env.CI,'true','This bootstrap test is only for disposable CI databases.');
  const target=new URL(process.env.METAONTOOS_CI_DATABASE_URL);
  assert.ok(['127.0.0.1','localhost'].includes(target.hostname));
  assert.equal(target.port,'56422');assert.equal(target.pathname,'/postgres');assert.equal(target.username,'postgres');
  // Never replace an existing private configuration, including a developer checkout's.
  for(const file of [runtimeFile,adminFile])await assert.rejects(access(file),{code:'ENOENT'});
  const configured=bootstrap();
  assert.equal(configured.status,0,configured.stderr);
  const runtimeBytes=await readFile(runtimeFile),adminBytes=await readFile(adminFile);
  const config=JSON.parse(runtimeBytes),appTarget=new URL(config.databaseUrl);
  assert.equal(appTarget.username,'metaontoos_ontology_app');
  assert.equal(appTarget.hostname,target.hostname);assert.equal(appTarget.port,target.port);assert.equal(appTarget.pathname,target.pathname);
  const sql=postgres(config.databaseUrl,{max:1,onnotice:()=>{}});
  const rollback=new Error('roll back bootstrap probe');
  const workspaceId='test-ci-bootstrap-'+randomUUID(),id=randomUUID();
  try{
    const [role]=await sql`select rolsuper,rolcreatedb,rolcreaterole,rolinherit,rolreplication,rolbypassrls from pg_roles where rolname=current_user`;
    assert.deepEqual(Object.values(role),[false,false,false,false,false,false]);
    await assert.rejects(sql.begin(async tx=>{
      await tx`select set_config('metaontoos.workspace_id',${workspaceId},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;
      await tx`insert into metaontoos_shared.workspaces(id,operator_id,revision,state) values(${workspaceId},${config.operatorId},0,'{}')`;
      await tx`insert into metaontoos_ai.resources(workspace_id,id,key,kind,name,revision,status,draft,created_at,updated_at,created_by,updated_by)
        values(${workspaceId},${id},'bootstrap_employee','employee','Bootstrap employee',0,'active','{}','now','now',${config.operatorId},${config.operatorId})`;
      await tx`insert into metaontoos_ai.versions(workspace_id,resource_id,version,name,config,at,actor_id,kind)
        values(${workspaceId},${id},1,'Bootstrap employee','{}','now',${config.operatorId},'employee')`;
      assert.equal((await tx`select kind from metaontoos_ai.resources where workspace_id=${workspaceId} and id=${id}`)[0].kind,'employee');
      assert.equal((await tx`select kind from metaontoos_ai.versions where workspace_id=${workspaceId} and resource_id=${id}`)[0].kind,'employee');
      const [grants]=await tx`select has_table_privilege(current_user,'metaontoos_ai.versions','UPDATE') as update,has_table_privilege(current_user,'metaontoos_ai.versions','DELETE') as delete`;
      assert.deepEqual(grants,{update:false,delete:false});
      await tx`select set_config('metaontoos.workspace_id','other-workspace',true)`;
      assert.equal((await tx`select id from metaontoos_ai.resources where id=${id}`).length,0);
      throw rollback;
    }),error=>error===rollback);
    await sql.begin(async tx=>{
      await tx`select set_config('metaontoos.workspace_id',${workspaceId},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;
      assert.equal((await tx`select id from metaontoos_shared.workspaces where id=${workspaceId}`).length,0);
    });
  }finally{await sql.end();}
  // The actual script must reject an initialized schema without rotating its config.
  const repeated=bootstrap();
  assert.equal(repeated.status,1);
  assert.deepEqual(await readFile(runtimeFile),runtimeBytes);
  assert.deepEqual(await readFile(adminFile),adminBytes);
});
