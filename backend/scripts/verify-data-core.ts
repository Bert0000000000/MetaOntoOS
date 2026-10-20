/** Read-only acceptance for the fixed local workspace. Emits metadata and digests, no raw row values. */
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {DataRepository} from '../src/data/repository.ts';
import {verifyTarget} from './local-target.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const development=JSON.parse(await readFile(resolve(root,'development.json'),'utf8'));
verifyTarget();
const config=await readConfig(resolve(development.runtimeRoot,'backend-config.json'));
assert.equal(config.workspaceId,development.workspaceId);assert.equal(config.operatorId,development.operatorId);
// Fixed-target, operator-only maintenance: business-session admission is verified separately.
// This script performs only catalog/get/rows and never reads credentials or starts HTTP work.
const db=postgres(config.databaseUrl,{max:1,onnotice:()=>{}}),data=new DataRepository({...config,auth:undefined});
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
async function inventory(){return db.begin('read only',async tx=>{
  await tx`select set_config('metaontoos.workspace_id',${config.workspaceId},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;
  const [record]=await tx`select (select revision::text from metaontoos_ontology.workspaces where id=${config.workspaceId}) as ontology_revision,
    (select md5(snapshot::text) from metaontoos_ontology.workspaces where id=${config.workspaceId}) as model_digest,
    (select count(*)::int from metaontoos_ontology.recognition_data_sets where workspace_id=${config.workspaceId}) as datasets,
    count(*)::int as rows,md5(coalesce(string_agg(md5(dataset_id||sheet||row_index::text||values::text),'' order by dataset_id,sheet,row_index),'')) as data_digest
    from metaontoos_ontology.recognition_data_rows where workspace_id=${config.workspaceId}`;
  return record;
});}
try{
  const before=await inventory(),first=await data.list({pageSize:50}),assets=[...first.items];
  for(let page=2;page<=first.pagination.totalPages;page++)assets.push(...(await data.list({page,pageSize:50})).items);
  assert.equal(new Set(assets.map(asset=>asset.id)).size,assets.length);
  assert.equal(first.summary.datasets,before.datasets);assert.equal(first.summary.storedRows,before.rows);
  assert.equal(assets.filter(asset=>asset.kind==='table').reduce((n,asset)=>n+asset.rowCount,0),before.rows);
  const empties=assets.filter(asset=>asset.kind==='table'&&asset.rowCount===0);
  for(const item of empties){const page=await data.rows(item.id,{pageSize:50});assert.deepEqual(page.rows,[]);assert.equal(page.pagination.total,0);}
  const largest=assets.filter(asset=>asset.kind==='table'&&asset.status==='active').sort((a,b)=>b.rowCount-a.rowCount)[0];
  let paging:Record<string,unknown>|null=null;
  if(largest){
    const page=await data.rows(largest.id,{pageSize:50}),lastPage=Math.max(1,Math.ceil(largest.rowCount/50)),last=await data.rows(largest.id,{page:lastPage,pageSize:50});
    assert.equal(last.rows.length,largest.rowCount===0?0:largest.rowCount-(lastPage-1)*50);
    const expected=await db.begin('read only',async tx=>{await tx`select set_config('metaontoos.workspace_id',${config.workspaceId},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;return tx`select original_row as row,values from metaontoos_ontology.recognition_data_rows where workspace_id=${config.workspaceId} and dataset_id=${largest.datasetId} and sheet=${largest.sheet} order by row_index desc limit 1`;});
    if(expected.length){const actual=last.rows.at(-1)!;assert.equal(actual.row,expected[0]!.row);assert.deepEqual(actual.values,last.columns.map(c=>expected[0]!.values[c.column-1]??''));}
    paging={asset:largest.name,totalRows:largest.rowCount,pageSize:50,totalPages:lastPage,firstPageRows:page.rows.length,lastPageRows:last.rows.length,lastOriginalRow:last.rows.at(-1)?.row??null,lastRowDigest:hash(last.rows.at(-1))};
  }
  const details=[];
  for(const item of assets){const detail=await data.get(item.id);assert.equal(detail.asset.rowCount,item.rowCount);details.push({asset:item.name,kind:item.kind,source:item.sourceName,rows:item.rowCount,columns:item.columnCount,sources:detail.sources.length,consumers:detail.consumers.length,scope:item.scope});}
  const after=await inventory();assert.deepEqual(after,before,'readback must not change ontology snapshots or stored file rows');
  const report={ok:true,checkedAt:new Date().toISOString(),sourceRevision:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),workingTreeClean:execFileSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8'}).trim()==='',scope:config.workspaceId,before,after,summary:first.summary,assetCount:assets.length,emptySheets:empties.map(asset=>asset.name),paging,assets:details};
  const directory=resolve(root,'integrations/dsh-workbench/verification/data-center-core');await mkdir(directory,{recursive:true});
  await writeFile(resolve(directory,'readback.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({ok:true,summary:report.summary,assetCount:assets.length,emptySheets:empties.length,paging,ontologyRevision:before.ontology_revision,unchanged:true},null,2));
}finally{await Promise.all([data.close(),db.end({timeout:5})]);}
