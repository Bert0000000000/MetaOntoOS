import { randomBytes } from 'node:crypto';
import { readFile,writeFile,mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { captureStatus } from './local-target.mjs';
const directory=new URL('../.local/',import.meta.url),configPath=new URL('runtime-config.json',directory);
try {
  const status=captureStatus(); await mkdir(directory,{recursive:true,mode:0o700});
  if(process.platform==='win32') {
    const owner=execFileSync('whoami',[],{encoding:'utf8'}).trim();
    execFileSync('icacls',[fileURLToPath(directory),'/inheritance:r','/grant:r',`${owner}:(OI)(CI)F`],{stdio:'pipe'});
  }
  let previous;
  try { previous=JSON.parse(await readFile(configPath,'utf8')); } catch(error) { if(error.code!=='ENOENT') throw error; }
  const url=new URL(status.DB_URL); url.username='metaontoos_ontology_app'; url.password=previous ? new URL(previous.databaseUrl).password : randomBytes(32).toString('hex');
  const config=previous??{databaseUrl:url.toString(),apiToken:randomBytes(32).toString('hex'),port:3104,workspaceId:'local-ontology',operatorId:'local-operator'};
  if(config.databaseUrl!==url.toString()||config.port!==3104||config.workspaceId!=='local-ontology'||config.operatorId!=='local-operator'||typeof config.apiToken!=='string'||config.apiToken.length<32) throw new Error('CONFIG_REJECTED');
  await writeFile(configPath,JSON.stringify(config,null,2)+'\n',{mode:0o600});
  await writeFile(new URL('migration-admin.json',directory),JSON.stringify({databaseUrl:status.DB_URL})+'\n',{mode:0o600});
  await writeFile(new URL('target-verification.json',directory),JSON.stringify({project:'metaontoos',workdir:'D:\\Hermes\\Runtime\\MetaOntoOS\\desktop',container:'supabase_db_metaontoos',host:'127.0.0.1',port:56422,statusCapturedAt:new Date().toISOString()})+'\n',{mode:0o600});
  console.log('Verified metaontoos Supabase loopback56422; private backend/.local/runtime-config.json ready.');
} catch { console.error('Local configuration failed; target or private configuration needs inspection. No secrets emitted.'); process.exitCode=1; }
