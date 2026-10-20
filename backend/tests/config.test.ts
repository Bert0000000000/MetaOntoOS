import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {readConfig} from '../src/config.ts';

test('dedicated personal AI test database requires exact name and test mode without relaxing connection restrictions',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'personal-ai-config-')),file=join(directory,'runtime.json');
 const oldMode=process.env.NODE_ENV,oldName=process.env.METAONTOOS_TEST_DATABASE_NAME,name='metaontoos_personal_ai_0123456789';
 const config={databaseUrl:`postgres://metaontoos_ontology_app:fixture@127.0.0.1:56422/${name}`,apiToken:'fixture'.repeat(8),port:3104,workspaceId:'plain-node',operatorId:'fixture-operator'};
 try{await writeFile(file,JSON.stringify(config));process.env.NODE_ENV='test';process.env.METAONTOOS_TEST_DATABASE_NAME=name;assert.deepEqual(await readConfig(file),config);
  for(const [mode,selected] of [['production',name],['test','postgres'],['test','metaontoos_personal_ai_wrong'],['test','metaontoos_personal_ai_9876543210']]){process.env.NODE_ENV=mode;process.env.METAONTOOS_TEST_DATABASE_NAME=selected;await assert.rejects(readConfig(file));}
  process.env.NODE_ENV='test';process.env.METAONTOOS_TEST_DATABASE_NAME=name;
  for(const databaseUrl of [`postgres://postgres:fixture@127.0.0.1:56422/${name}`,`postgres://metaontoos_ontology_app:fixture@remote.invalid:56422/${name}`]){await writeFile(file,JSON.stringify({...config,databaseUrl}));await assert.rejects(readConfig(file));}
 }finally{if(oldMode===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=oldMode;if(oldName===undefined)delete process.env.METAONTOOS_TEST_DATABASE_NAME;else process.env.METAONTOOS_TEST_DATABASE_NAME=oldName;await rm(directory,{recursive:true,force:true});}
});

test('launcher plain Node can import and validate private config with recognition bridge and trusted model network policies',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'metaontoos-plain-config-')),file=join(directory,'runtime.json');
 const config={databaseUrl:'postgres://metaontoos_ontology_app:fixture@127.0.0.1:56422/postgres',apiToken:'fixture'.repeat(8),port:3104,workspaceId:'plain-node',operatorId:'fixture-operator'};
 // Spawn execPath directly, without test runner execArgv or inherited loaders.
 const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!['NODE_OPTIONS','METAONTOOS_RECOGNITION_ORIGIN','METAONTOOS_RECOGNITION_TOKEN'].includes(key.toUpperCase())));
 const source=`const {readConfig}=await import(${JSON.stringify(new URL('../src/config.ts',import.meta.url).href)});const config=await readConfig(process.argv[1]);console.log(JSON.stringify({workspaceId:config.workspaceId,hasBridge:Boolean(config.recognitionBridge),modelNetwork:config.modelNetwork??null}));`;
 try{
  for(const recognitionBridge of [undefined,{origin:'http://127.0.0.1:3131',token:'fixture-bridge-'.repeat(4)}])for(const modelNetwork of [undefined,{allowedOrigins:[]},{allowedOrigins:[{origin:'https://api.deepseek.com'}]},{allowedOrigins:[{origin:'http://127.0.0.1:3132',addresses:['127.0.0.1']}]}]){
   await writeFile(file,JSON.stringify({...config,...(recognitionBridge?{recognitionBridge}:{}),...(modelNetwork?{modelNetwork}:{})}));
   const child=spawnSync(process.execPath,['--input-type=module','--eval',source,file],{env,encoding:'utf8',timeout:10000});
   assert.equal(child.status,0,child.stderr);assert.equal(child.error,undefined);
   assert.deepEqual(JSON.parse(child.stdout),{workspaceId:'plain-node',hasBridge:Boolean(recognitionBridge),modelNetwork:modelNetwork??null});
  }
  for(const modelNetwork of [{allowedOrigins:[{origin:'http://127.0.0.1:3132'}]},{allowedOrigins:[{origin:'https://api.deepseek.com/v1'}]},{allowedOrigins:[{origin:'https://user:secret@api.deepseek.com'}]},{allowedOrigins:[{origin:'https://api.deepseek.com',addresses:['not-an-ip']}]},{allowedOrigins:Array(33).fill({origin:'https://api.deepseek.com'})},{allowedOrigins:[],override:true}]){
   await writeFile(file,JSON.stringify({...config,modelNetwork}));const child=spawnSync(process.execPath,['--input-type=module','--eval',source,file],{env,encoding:'utf8',timeout:10000});
   assert.equal(child.status,1);assert.match(child.stderr,/Invalid trusted model|HTTP model origin requires/);assert.doesNotMatch(child.stderr,/ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX/);
  }
 }finally{assert.equal(dirname(resolve(directory)),resolve(tmpdir()));await rm(directory,{recursive:true,force:true});}
});

test('external private configuration retains validation and can be selected by the launcher',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'metaontoos-config-'));
  const file=join(directory,'runtime.json'),previous=process.env.METAONTOOS_API_CONFIG;
  const config={databaseUrl:'postgres://metaontoos_ontology_app:fixture@127.0.0.1:56422/postgres',apiToken:'fixture'.repeat(8),port:3104,workspaceId:'local-ontology',operatorId:'local-operator',vaultKey:'x'.repeat(43)};
  try {
    await writeFile(file,JSON.stringify(config));
    process.env.METAONTOOS_API_CONFIG=file;
    assert.deepEqual(await readConfig(),config);
    await writeFile(file,JSON.stringify({...config,databaseUrl:'postgres://postgres:fixture@remote.invalid:5432/postgres'}));
    await assert.rejects(readConfig(),/invalid/);
  } finally {
    if(previous===undefined)delete process.env.METAONTOOS_API_CONFIG;else process.env.METAONTOOS_API_CONFIG=previous;
    assert.equal(dirname(resolve(directory)),resolve(tmpdir()));
    await rm(directory,{recursive:true,force:true});
  }
});

test('launcher plain Node validates data network policies without loading runtime domain syntax',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'metaontoos-data-config-')),file=join(directory,'runtime.json');
  const config={databaseUrl:'postgres://metaontoos_ontology_app:fixture@127.0.0.1:56422/postgres',apiToken:'fixture'.repeat(8),port:3104,workspaceId:'plain-node-data',operatorId:'fixture-operator'};
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!['NODE_OPTIONS','METAONTOOS_RECOGNITION_ORIGIN','METAONTOOS_RECOGNITION_TOKEN'].includes(key.toUpperCase())));
  const source=`const {readConfig}=await import(${JSON.stringify(new URL('../src/config.ts',import.meta.url).href)});const config=await readConfig(process.argv[1]);console.log(JSON.stringify({workspaceId:config.workspaceId,dataNetwork:config.dataNetwork??null}));`;
  try{
    for(const dataNetwork of [undefined,{allowedOrigins:[]},{allowedOrigins:[{origin:'https://erp.example',readOnlyPostTemplates:[]}]},{allowedOrigins:[{origin:'http://127.0.0.1:3133',addresses:['127.0.0.1'],readOnlyPostTemplates:['a'.repeat(64)]}]}]){
      await writeFile(file,JSON.stringify({...config,...(dataNetwork?{dataNetwork}:{})}));
      const child=spawnSync(process.execPath,['--input-type=module','--eval',source,file],{env,encoding:'utf8',timeout:10000});
      assert.equal(child.status,0,child.stderr);assert.equal(child.error,undefined);
      assert.deepEqual(JSON.parse(child.stdout),{workspaceId:'plain-node-data',dataNetwork:dataNetwork??null});
    }
    for(const dataNetwork of [{allowedOrigins:[{origin:'http://127.0.0.1:3133'}]},{allowedOrigins:[{origin:'https://erp.example/api'}]},{allowedOrigins:[{origin:'https://erp.example',readOnlyPostTemplates:['not-a-fingerprint']}]},{allowedOrigins:[{origin:'https://erp.example',readOnlyPostTemplates:Array(33).fill('a'.repeat(64))}]},{allowedOrigins:[],override:true}]){
      await writeFile(file,JSON.stringify({...config,dataNetwork}));
      const child=spawnSync(process.execPath,['--input-type=module','--eval',source,file],{env,encoding:'utf8',timeout:10000});
      assert.equal(child.status,1);assert.match(child.stderr,/Invalid trusted data network policy/);assert.doesNotMatch(child.stderr,/ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX/);
    }
  }finally{assert.equal(dirname(resolve(directory)),resolve(tmpdir()));await rm(directory,{recursive:true,force:true});}
});
