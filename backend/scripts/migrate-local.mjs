import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { verifyTarget,captureStatus } from './local-target.mjs';
import { applyFiles,filesFor } from './migration-manifest.mjs';
let admin,app,stage='target';
try {
  verifyTarget(); const current=captureStatus();
  const config=JSON.parse(await readFile(new URL('../.local/runtime-config.json',import.meta.url),'utf8'));
  const saved=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
  if(saved.databaseUrl!==current.DB_URL) throw new Error('ADMIN_CONFIG_DRIFT');
  const url=new URL(config.databaseUrl),password=decodeURIComponent(url.password);
  if(url.username!=='metaontoos_ontology_app'||!['127.0.0.1','localhost'].includes(url.hostname)||url.port!=='56422'||url.pathname!=='/postgres') throw new Error('ROLE_TARGET_REJECTED');
  stage='schema'; admin=postgres(saved.databaseUrl,{max:1,onnotice:()=>{}});
  await admin.begin(async tx=>{
    await tx`SELECT pg_advisory_xact_lock(672493011)`;
    const role=await tx`SELECT rolname FROM pg_roles WHERE rolname='metaontoos_ontology_app'`;
    stage='create-role'; if(!role.length) await tx.unsafe('CREATE ROLE metaontoos_ontology_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS');
    stage='alter-role';
    const flags=await tx`SELECT rolsuper,rolcreatedb,rolcreaterole,rolinherit,rolreplication,rolbypassrls FROM pg_roles WHERE rolname='metaontoos_ontology_app'`;
    if(!flags.length||Object.values(flags[0]).some(Boolean)) throw new Error('ROLE_PRIVILEGES_REJECTED');
    await tx.unsafe(`ALTER ROLE metaontoos_ontology_app LOGIN PASSWORD '${password.replaceAll("'","''")}'`);
    const memberships=await tx`SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='metaontoos_ontology_app')`;
    if(memberships.length) throw new Error('UNEXPECTED_ROLE_MEMBERSHIP');
    stage='migration-sql'; await applyFiles(tx,filesFor('ontology'));
  });
  stage='role-check'; app=postgres(config.databaseUrl,{max:1});
  const probe=`migration-check-${randomUUID()}`;
  await app.begin(async tx=>{
    await tx`SELECT set_config('metaontoos.workspace_id',${probe},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;
    // The single workspace root is created first: ontology.workspaces may not exist without it.
    const rooted=(await tx`SELECT to_regclass('metaontoos_shared.workspaces') AS t`)[0].t!==null;
    if(rooted) await tx`INSERT INTO metaontoos_shared.workspaces(id,operator_id,revision,state) VALUES(${probe},${config.operatorId},0,'{}')`;
    await tx`INSERT INTO metaontoos_ontology.workspaces(id,operator_id,revision,snapshot) VALUES(${probe},${config.operatorId},0,'{}')`;
    if((await tx`SELECT id FROM metaontoos_ontology.workspaces`).length!==1) throw new Error('RLS_READ_FAILED');
    await tx`UPDATE metaontoos_ontology.workspaces SET revision=1 WHERE id=${probe}`;
    if((await tx`SELECT revision FROM metaontoos_ontology.workspaces WHERE id=${probe}`)[0]?.revision!=='1') throw new Error('ROLE_WRITE_FAILED');
    await tx`SELECT set_config('metaontoos.workspace_id','unrelated-workspace',true)`;
    if((await tx`SELECT id FROM metaontoos_ontology.workspaces`).length) throw new Error('RLS_ISOLATION_FAILED');
  });
  await admin`DELETE FROM metaontoos_ontology.workspaces WHERE id=${probe}`;
  await admin`DELETE FROM metaontoos_shared.workspaces WHERE id=${probe}`;
  console.log('Ontology migration ready; restricted-role read/write and workspace RLS verified.');
} catch(error) { console.error(`Ontology migration failed at ${stage}; code ${/^[A-Z0-9_]{1,40}$/.test(error.code??'')?error.code:'LOCAL_CHECK'}. No secrets emitted.`); process.exitCode=1; }
finally { await app?.end(); await admin?.end(); }
