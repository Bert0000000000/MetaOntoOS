import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {readConfig} from '../src/config.ts';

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
