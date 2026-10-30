import {readFile,writeFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import postgres from 'postgres';
import {captureStatus} from './local-target.mjs';
import {applyFiles,filesFor} from './migration-manifest.mjs';
let admin;
try {
  const current=captureStatus(),file=new URL('../.local/runtime-config.json',import.meta.url),config=JSON.parse(await readFile(file,'utf8'));
  const saved=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
  if(saved.databaseUrl!==current.DB_URL)throw Error('TARGET_DRIFT');
  const url=new URL(config.databaseUrl);
  if(url.username!=='metaontoos_ontology_app'||url.hostname!=='127.0.0.1'||url.port!=='56422'||url.pathname!=='/postgres')throw Error('TARGET_REJECTED');
  admin=postgres(saved.databaseUrl,{max:1,onnotice:()=>{}});
  // 0020/0021/0022 belong to this group as well as others: on a fresh database the ontology runner
  // executes before this schema exists and its to_regclass guard skips that work.
  await admin.begin(async tx=>{
    await tx`select pg_advisory_xact_lock(672493012)`;
    await applyFiles(tx,filesFor('shared'));
  });
  if(!config.vaultKey){if((await admin`select 1 from metaontoos_shared.secrets where workspace_id=${config.workspaceId} limit 1`).length)throw Error('EXISTING_VAULT_KEY_REQUIRED');config.vaultKey=randomBytes(32).toString('base64url');await writeFile(file,JSON.stringify(config,null,2)+'\n',{mode:0o600});}
  console.log('Verified Supabase target; shared schema migrated without resetting data or application credentials.');
}catch{console.error('Shared migration failed; inspect private target configuration. No credentials emitted.');process.exitCode=1;}
finally{await admin?.end();}
