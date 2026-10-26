import {readFile,writeFile,mkdir,open,unlink,rename,link,lstat,chmod,realpath} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomBytes,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';
import {STORAGE,STORAGE_ENV,fail,storageLabels,validateStorageTarget,setupOntologyStorage,readOntologyStorageStatus} from './ontology-storage-core.mjs';

const exec=promisify(execFile);
async function runQuiet(file,args,options={}) {
  try{return (await exec(file,args,{windowsHide:true,encoding:'utf8',maxBuffer:4*1024*1024,...options})).stdout;}
  catch{fail('EXTERNAL_COMMAND_FAILED');}
}
async function regularFile(file) {
  const info=await lstat(file);
  if(!info.isFile()||info.isSymbolicLink())fail('PRIVATE_FILE_REJECTED');
  return info;
}
async function optionalJson(file) {
  try{await regularFile(file);return JSON.parse(await readFile(file,'utf8'));}
  catch(error){if(error.code==='ENOENT')return null;throw error;}
}
const equalJson=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

/** No external command's stderr or credential-bearing arguments are printed. */
export function createStorageRuntime({checkout,topology,run=runQuiet,fetcher=fetch,graphTimeoutMs=45000,protectDirectory,copyAcl,captureStatus,postgresFactory}) {
  const privateDirectory=resolve(topology.runtimeRoot,'ontology-storage');
  const configFile=resolve(topology.runtimeRoot,'backend-config.json'),receiptFile=resolve(privateDirectory,'receipt.json');
  async function powershell(script,env) {
    // A PowerShell 7 host can otherwise make Windows PowerShell load incompatible modules.
    await run('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from("$ErrorActionPreference='Stop';"+script,'utf16le').toString('base64')],{env:{...process.env,PSModulePath:resolve(process.env.SystemRoot??'C:/Windows','System32/WindowsPowerShell/v1.0/Modules'),...env}});
  }
  const secureDirectory=protectDirectory??(async directory=>{
    if(process.platform!=='win32'){await chmod(directory,0o700);return;}
    // Load and persist only the DACL. Set-Acl on a fresh security descriptor can
    // request SACL privileges when applied again to an already protected directory.
    await powershell(`
      $path=$env:METAONTOOS_ACL_DESTINATION;
      $sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User;
      $owner=[System.IO.Directory]::GetAccessControl($path,[System.Security.AccessControl.AccessControlSections]::Owner).GetOwner([System.Security.Principal.SecurityIdentifier]);
      if($owner.Value -ne $sid.Value){throw 'PRIVATE_DIRECTORY_OWNER_REJECTED'};
      $acl=[System.IO.Directory]::GetAccessControl($path,[System.Security.AccessControl.AccessControlSections]::Access);
      $acl.SetAccessRuleProtection($true,$false);
      foreach($rule in @($acl.GetAccessRules($true,$false,[System.Security.Principal.SecurityIdentifier]))){$acl.RemoveAccessRuleSpecific($rule)};
      foreach($id in @($sid,(New-Object System.Security.Principal.SecurityIdentifier('S-1-5-18')))){
        $rule=New-Object System.Security.AccessControl.FileSystemAccessRule($id,'FullControl','ContainerInherit,ObjectInherit','None','Allow');
        $acl.AddAccessRule($rule)
      };
      [System.IO.Directory]::SetAccessControl($path,$acl)
    `,{METAONTOOS_ACL_DESTINATION:directory});
  });
  const preserveAcl=copyAcl??(async(source,destination)=>{
    if(process.platform==='win32')await powershell('Get-Acl -LiteralPath $env:METAONTOOS_ACL_SOURCE | Set-Acl -LiteralPath $env:METAONTOOS_ACL_DESTINATION',{METAONTOOS_ACL_SOURCE:source,METAONTOOS_ACL_DESTINATION:destination});
    else await chmod(destination,(await regularFile(source)).mode&0o777);
  });
  async function prepareDirectory() {
    await mkdir(privateDirectory,{recursive:true,mode:0o700});
    const info=await lstat(privateDirectory);if(!info.isDirectory()||info.isSymbolicLink())fail('PRIVATE_DIRECTORY_REJECTED');
    await secureDirectory(privateDirectory);
  }
  async function temporary(contents,aclSource) {
    // Same-parent rename preserves inherited ACLs. Apply ACL before writing secrets.
    const file=resolve(aclSource?dirname(aclSource):privateDirectory,'.ontology-storage-'+randomUUID()+'.tmp'),handle=await open(file,'wx',0o600);
    try{if(aclSource)await preserveAcl(aclSource,file);await handle.writeFile(contents,'utf8');await handle.sync();}
    catch(error){await handle.close();await unlink(file).catch(()=>{});throw error;}
    await handle.close();
    return file;
  }
  async function exclusiveFile(destination,contents) {
    const temp=await temporary(contents);
    try{await link(temp,destination);}finally{await unlink(temp).catch(()=>{});}
  }
  async function withSql(config,callback) {
    const postgres=postgresFactory??createRequire(resolve(checkout,'backend/package.json'))('postgres');
    const sql=postgres(config.databaseUrl,{max:1,onnotice:()=>{},connect_timeout:5,idle_timeout:5});
    try{return await callback(sql);}finally{await sql.end({timeout:5});}
  }
  async function inspect(kind,name) {
    // A failed daemon/list operation is an error, never interpreted as absent.
    const names=(await run('docker',[kind,'ls',...(kind==='container'?['--all']:[]),'--format','{{.Name'+(kind==='container'?'s':'')+'}}'])).trim().split(/\r?\n/);
    if(!names.includes(name))return null;
    const result=JSON.parse(await run('docker',[kind,'inspect',name]));
    if(result.length!==1)fail('RESOURCE_INSPECTION_FAILED');return result[0];
  }
  const labelArgs=receipt=>Object.entries(storageLabels(receipt)).flatMap(([key,value])=>['--label',key+'='+value]);
  return {
    newIdentity:()=>({ownerId:randomUUID(),password:randomBytes(32).toString('base64url')}),
    async readConfig() {
      const config=await optionalJson(configFile);
      if(config&&(await realpath(topology.runtimeRoot)).toLowerCase()!==resolve(topology.runtimeRoot).toLowerCase())fail('RUNTIME_PATH_REJECTED');
      return config;
    },
    readReceipt:()=>optionalJson(receiptFile),
    async lock(callback) {
      await prepareDirectory();const file=resolve(privateDirectory,'command.lock');
      let handle;try{handle=await open(file,'wx',0o600);}catch{fail('COMMAND_LOCKED');}
      try{await handle.writeFile(JSON.stringify({pid:process.pid,startedAt:new Date().toISOString()}));await handle.sync();return await callback();}
      finally{await handle.close();await unlink(file);}
    },
    async writeReceipt(next,previous) {
      if(previous&&(Object.entries(previous).some(([key,value])=>next[key]!==value)||Object.keys(next).some(key=>!Object.hasOwn(previous,key)&&!['containerId','volumeCreatedAt'].includes(key))))fail('RECEIPT_WRITE_CONFLICT');
      if(!equalJson(await optionalJson(receiptFile),previous))fail('RECEIPT_WRITE_CONFLICT');
      if(previous===null) {
        try{await exclusiveFile(receiptFile,JSON.stringify(next,null,2)+'\n');}catch{fail('RECEIPT_WRITE_CONFLICT');}
      } else {
        const temp=await temporary(JSON.stringify(next,null,2)+'\n');
        try{if(!equalJson(await optionalJson(receiptFile),previous))fail('RECEIPT_WRITE_CONFLICT');await rename(temp,receiptFile);}finally{await unlink(temp).catch(()=>{});}
      }
    },
    async verifySupabase(config) {
      const capture=captureStatus??(await import('../backend/scripts/local-target.mjs')).captureStatus;
      const current=await capture(),saved=await optionalJson(resolve(checkout,'backend/.local/migration-admin.json'));
      if(!saved||saved.databaseUrl!==current.DB_URL)fail('SUPABASE_REJECTED');
      await withSql(config,async sql=>{
        const [role]=await sql.unsafe("SELECT current_user AS role,current_database() AS database,rolsuper,rolcreatedb,rolcreaterole,rolinherit,rolreplication,rolbypassrls,EXISTS(SELECT 1 FROM pg_auth_members WHERE member=r.oid) AS membership FROM pg_roles r WHERE rolname=current_user");
        if(!role||role.role!=='metaontoos_ontology_app'||role.database!=='postgres'||['rolsuper','rolcreatedb','rolcreaterole','rolinherit','rolreplication','rolbypassrls','membership'].some(key=>role[key]!==false))fail('SUPABASE_REJECTED');
      });
    },
    async inspectImage() {
      const result=JSON.parse(await run('docker',['image','inspect',STORAGE.image]));
      if(result.length!==1)fail('IMAGE_REJECTED');return result[0];
    },
    async inspectResources() {
      const [container,volume]=await Promise.all([inspect('container',STORAGE.container),inspect('volume',STORAGE.volume)]);return {container,volume};
    },
    async createVolume(receipt) {await run('docker',['volume','create',...labelArgs(receipt),STORAGE.volume]);},
    async createContainer(receipt) {
      await run('docker',['container','create','--name',STORAGE.container,...labelArgs(receipt),'--network','bridge','--restart','unless-stopped','--cpus','1.5','--memory','1536m','--publish','127.0.0.1:56643:7474','--mount','type=volume,src='+STORAGE.volume+',dst=/data','--env','NEO4J_AUTH',...Object.entries(STORAGE_ENV).flatMap(([key,value])=>['--env',key+'='+value]),STORAGE.image],{env:{...process.env,NEO4J_AUTH:'neo4j/'+receipt.password}});
    },
    async startContainer(id) {await run('docker',['container','start',id]);},
    async waitGraph(receipt) {
      const deadline=Date.now()+graphTimeoutMs;
      do {
        try {
          const response=await fetcher(STORAGE.origin+'/db/neo4j/query/v2',{method:'POST',headers:{Authorization:'Basic '+Buffer.from(receipt.username+':'+receipt.password).toString('base64'),Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({statement:'RETURN 1 AS ok'}),redirect:'error',signal:AbortSignal.timeout(2000)});
          const body=await response.json();
          if(response.ok&&!body.errors?.length&&equalJson(body.data,{fields:['ok'],values:[[1]]}))return;
        }catch{/* Transport and database diagnostics stay private. */}
        if(Date.now()>=deadline)break;await delay(500);
      }while(Date.now()<deadline);
      fail('GRAPH_UNAVAILABLE');
    },
    async addKernel(previous,kernel) {
      await regularFile(configFile);const original=await readFile(configFile,'utf8');
      if(!equalJson(JSON.parse(original),previous)||previous.ontologyKernel!==undefined)fail('CONFIG_WRITE_CONFLICT');
      const backup=resolve(privateDirectory,'backend-config.before-ontology.json');
      try{await exclusiveFile(backup,original);}catch(error){if(error.code!=='EEXIST')fail('CONFIG_BACKUP_CONFLICT');await regularFile(backup);if(await readFile(backup,'utf8')!==original)fail('CONFIG_BACKUP_CONFLICT');}
      const temp=await temporary(JSON.stringify({...previous,ontologyKernel:kernel},null,2)+'\n',configFile);
      try{
        if(await readFile(configFile,'utf8')!==original)fail('CONFIG_WRITE_CONFLICT');
        await rename(temp,configFile);
      }finally{await unlink(temp).catch(()=>{});}
    },
    async migrate() {
      const npm=process.env.npm_execpath??resolve(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
      await run(process.execPath,[npm,'run','migrate:data','--prefix','backend'],{cwd:checkout,env:{...process.env,METAONTOOS_API_CONFIG:configFile,METAONTOOS_ONTOLOGY_CONFIG:configFile}});
    },
    async mappingStatus(config) {
      return withSql(config,async sql=>{
        const [table]=await sql.unsafe("SELECT to_regclass('metaontoos_data.mapping_runs')::text AS name");
        if(!table?.name)return 'missing';
        const [checks]=await sql.unsafe("SELECT relrowsecurity AS rls,relforcerowsecurity AS forced,has_table_privilege(current_user,'metaontoos_data.mapping_runs','SELECT') AS can_select,has_table_privilege(current_user,'metaontoos_data.mapping_runs','INSERT') AS can_insert,has_column_privilege(current_user,'metaontoos_data.mapping_runs','status','UPDATE') AS can_update,EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='mapping_runs' AND policyname='workspace_scope') AS policy FROM pg_class WHERE oid='metaontoos_data.mapping_runs'::regclass");
        return checks&&['rls','forced','can_select','can_insert','can_update','policy'].every(key=>checks[key]===true)?'ready':'error';
      });
    },
  };
}

export async function main(command=process.argv[2]) {
  try {
    if(!['setup','status'].includes(command))fail('USE_DATA_SETUP_OR_STATUS');
    if(process.platform!=='win32')fail('WINDOWS_CANONICAL_RUNTIME_REQUIRED');
    const checkout=await realpath(fileURLToPath(new URL('../',import.meta.url)));
    const topology=JSON.parse(await readFile(resolve(checkout,'development.json'),'utf8'));
    const branch=(await runQuiet('git',['branch','--show-current'],{cwd:checkout})).trim();
    const io=createStorageRuntime({checkout,topology,graphTimeoutMs:command==='status'?0:45000});
    const target={checkout,topology,branch};
    if(command==='setup') {
      const config=await io.readConfig();validateStorageTarget({...target,config});
      console.log(JSON.stringify(await setupOntologyStorage({...target,config},io),null,2));
    } else {
      const status=await readOntologyStorageStatus(target,io);console.log(JSON.stringify(status,null,2));if(!status.ready)process.exitCode=1;
    }
  }catch(error){
    // Only deliberate codes are public. JSON/filesystem/driver errors can include secrets.
    const code=/^[A-Z][A-Z_]{2,60}$/.test(error.message??'')?error.message:'STORAGE_COMMAND_FAILED';
    console.error(code+'; existing data and credentials retained. See docs/development/ontology-storage.md.');process.exitCode=1;
  }
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await main();
