import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PgDialect} from 'drizzle-orm/pg-core';
import type {SQL} from 'drizzle-orm';
import {DataRepository} from '../src/data/repository.ts';
import {assetIdentity} from '../src/data/domain.ts';
import {emptyModel} from '../src/ontology/domain.ts';
import {initialSharedState} from '../src/shared/domain.ts';
import {createHttpDataService} from '../../frontend/packages/workbench/src/services/http-data-service.ts';
import type {SharedState,Grant} from '../../frontend/packages/workbench/src/contracts/shared.ts';
import type {OntologyModel} from '../../frontend/packages/workbench/src/contracts/ontology.ts';
import type {LocalFileSource} from '../../frontend/packages/workbench/src/contracts/ontology-local-sources.ts';

const datasetId='a'.repeat(64),sha256='b'.repeat(64),sheet='CSV',createdAt='2026-10-20T04:00:00.000Z';
// This older parsed-file-data-v1 identity is an alias of the current canonical dataset.
const legacyAlias='06829b1855af5de26ca76c979dae11bb5a7af1274717940a6744d02f019c1206';
const assetId=assetIdentity(datasetId,'table',sheet);
const storedAsset={dataset_id:datasetId,sha256,created_at:createdAt,kind:'table',sheet,
  structure:{scope:'original',columns:[{column:1,name:'物料',types:{string:1}},{column:2,name:'成本',types:{number:1}}]},
  row_count:1,name:'物料台账',source_name:'物料.csv',description:'已保存的物料记录',status:'active',revision:0,updated_at:null};

/** Replace only the external SQL boundary; repository authorization and DTO projection stay real. */
function repositoryFixture(options:{state?:SharedState;model?:OntologyModel;aliases?:string[];sourceCount?:number}={}){
  const state=options.state??initialSharedState('owner'),model=options.model??emptyModel(),sourceCount=options.sourceCount??0;
  const sourceRows=Array.from({length:sourceCount},(_,index)=>({
    task_id:'task-'+String(index).padStart(3,'0'),file_id:'file-'+String(index).padStart(3,'0'),name:'物料.csv',
    entry:'upload',task_status:'parsed',file_status:'parsed',created_at:createdAt,original_available:true,
  }));
  const dialect=new PgDialect();
  const tx={execute:async(query:SQL)=>{
    const {sql:text,params}=dialect.sqlToQuery(query);
    if(text.includes('set_config'))return [];
    if(/select \* from named where dataset_id/.test(text))return [structuredClone(storedAsset)];
    if(text.includes('select state from metaontoos_shared.workspaces'))return [{state:structuredClone(state)}];
    if(text.includes('from metaontoos_ontology.recognition_tasks t cross join lateral')){
      const token=/\blimit\s+(\d+|\$\d+)/i.exec(text)?.[1];
      const limit=token?.startsWith('$')?Number(params[Number(token.slice(1))-1]):Number(token);
      if(!Number.isSafeInteger(limit)||limit<1)throw new Error('Source queries must remain bounded.');
      const withTotal=/count\s*\(\s*\*\s*\)\s+over\s*\(/i.test(text);
      return sourceRows.slice(0,limit).map(row=>({...row,...(withTotal?{total_count:String(sourceCount)}:{})}));
    }
    if(text.includes('from metaontoos_ontology.recognition_data_aliases'))return (options.aliases??[]).map(id=>({id}));
    if(text.includes("snapshot->'model'"))return [{model:structuredClone(model)}];
    if(text.includes('from metaontoos_ontology.recognition_index_builds'))return [];
    // Recent-view tracking is its own side table; it does not mutate the projected business data.
    if(text.includes('metaontoos_data.asset_views'))return [];
    throw new Error('Unexpected SQL in read-only data projection fixture: '+text);
  }};
  const connection={client:{end:async()=>{}},db:{transaction:async<T>(run:(transaction:typeof tx)=>Promise<T>)=>run(tx)}} as unknown as NonNullable<ConstructorParameters<typeof DataRepository>[1]>;
  const repository=new DataRepository({databaseUrl:'postgres://unused.invalid/unused',apiToken:'unused',port:3104,workspaceId:'projection-fixture',operatorId:'owner'},connection);
  return {repository};
}

test('a hidden-read field keeps metadata editing unavailable even with an unrestricted write grant',async()=>{
  const state=initialSharedState('owner');
  const grants:Grant[]=[
    {resourceId:'data',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:['成本']},
    {resourceId:'data',actions:['write'],effect:'allow',recordScope:'all',hiddenFields:[]},
  ];
  state.members.push({id:'reader',name:'受限读取者',kind:'human',email:'',status:'active',roleIds:['mixed-data'],delegateId:''});
  state.roles.push({id:'mixed-data',name:'受限读取和完整写入',status:'active',builtin:false,version:1,draft:{grants},effective:{grants}});
  const {repository}=repositoryFixture({state});
  const detail=await repository.forActor({principalId:'reader',createdAt:new Date().toISOString()}).get(assetId);
  assert.equal(detail.canEdit,false,'a hidden-read detail must not advertise complete editing access');
  assert.equal(detail.hiddenColumnCount,1);
  assert.deepEqual(detail.columns.map(column=>column.name),['物料']);
  const service=createHttpDataService({fetch:async()=>new Response(JSON.stringify(detail),{headers:{'Content-Type':'application/json'}})});
  assert.equal((await service.get(assetId)).canEdit,false,'the real client must accept the repository detail DTO');
});

test('a retained formal source without dataSetId is counted through its stored dataset alias',async()=>{
  const file:LocalFileSource={taskId:'legacy-task',fileId:'legacy-file',name:'物料.csv',sha256,size:32,format:'csv',entry:'upload',
    adoptedAt:'2026-10-17T00:00:00.000Z',available:true,previewStatus:'saved',tableSheets:[sheet],textBlockIds:[],tableSelections:[],
    tables:[{sheet,headerRow:1,columnStart:1,columnCount:2,rowCount:2,dataRowCount:1,sampledRows:2,sampleLimit:20,
      columns:[{column:1,name:'物料',types:{string:1},nonEmpty:1,distinct:1},{column:2,name:'成本',types:{number:1},nonEmpty:1,distinct:1}],
      rows:[{row:1,values:['物料','成本']},{row:2,values:['A','999']}]}],excerpts:[]};
  const model=emptyModel();
  model.releases.push({publication:'formal',version:'1.0.0',objectId:'material-object',objectName:'物料对象',snapshot:{},publishedAt:createdAt,
    localSource:{objectId:'material-object',objectName:'物料对象',propertyCount:2,origin:'file',files:[file],
      storage:{table:'metaontoos_ontology.objects',objectKey:'material',status:'available',definitionRecords:1,businessRecords:null,columns:[],fields:[]}}});
  const {repository}=repositoryFixture({model,aliases:[legacyAlias]});
  const detail=await repository.get(assetId);
  assert.equal(detail.consumersRestricted,false);
  assert.deepEqual(detail.consumers,[{objectId:'material-object',name:'物料对象',version:'1.0.0',bindingCount:1}]);
});

test('bounded source details report every omitted upload after the first hundred',async()=>{
  const {repository}=repositoryFixture({sourceCount:245});
  const detail=await repository.get(assetId);
  assert.equal(detail.sources.length,100);
  assert.equal(detail.omittedSources,145,'the omission count must include sources beyond the SQL page limit');
  assert.deepEqual(detail.sources[0],{taskId:'task-000',fileId:'file-000',name:'物料.csv',entry:'upload',taskStatus:'parsed',fileStatus:'parsed',createdAt,originalAvailable:true});
});
