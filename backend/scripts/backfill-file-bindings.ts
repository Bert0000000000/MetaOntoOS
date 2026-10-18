import {readConfig} from '../src/config.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {mkdir,writeFile} from 'node:fs/promises';

const configFile=process.env.METAONTOOS_ONTOLOGY_CONFIG||'D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json';
const config=await readConfig(configFile);
const repository=new OntologyRepository(config);
try{
 const before=await repository.load();
 await mkdir('.local',{recursive:true});
 await writeFile(`.local/ontology-before-file-bindings-${BeforeDate()}.json`,JSON.stringify(before,null,2));
 const after=await repository.bindAdoptedFiles();
 console.log(JSON.stringify({
  beforeRevision:before.revision,
  afterRevision:after.revision,
  objects:after.model.working.objects.length,
  sources:Array.isArray(after.model.sources)?after.model.sources.length:0,
  bindings:after.model.working.bindings.length,
  fileBindings:after.model.working.bindings.filter(binding=>binding.assetRef?.provider==='local-file').length,
 },null,2));
}finally{
 await (repository as unknown as {client?:{end:()=>Promise<void>}}).client?.end?.();
}

function BeforeDate(){return new Date().toISOString().replace(/[:.]/g,'-');}
