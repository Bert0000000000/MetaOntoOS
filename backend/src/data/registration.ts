import {sql} from 'drizzle-orm';
import {isDeepStrictEqual} from 'node:util';
import {OntologyRepository} from '../ontology/repository.ts';
import {DomainError,assertRevision} from '../ontology/domain.ts';
import {keys,text,fingerprint} from '../recognition/domain.ts';
import {storedDataSet,assertStoredAssetEnabled} from './file-store.ts';
import {assetIdentity,decodeAssetIdentity} from './domain.ts';
import {ensureRegisteredFileSources,fileSourceId,type RegisteredFileMetadata} from '../ontology/file-bindings.ts';
import type {RegisterParsedFilesInput,ParsedFilesRegistration} from '../../../frontend/packages/workbench/src/contracts/data.ts';
import type {RecognitionTask} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';

const invalid=(message:string):never=>{throw new DomainError(message,422,'INVALID_DATA_REQUEST');};
export function registrationInput(value:unknown):RegisterParsedFilesInput {
 if(Buffer.byteLength(JSON.stringify(value)??'','utf8')>16*1024)invalid('文件登记请求超过 16 KiB。');
 keys(value,['requestId','taskId','taskRevision','modelRevision','files','previousAssetId']);const input=value as RegisterParsedFilesInput;
 text(input.requestId,100);text(input.taskId,100);
 if(input.previousAssetId!==undefined){if(typeof input.previousAssetId!=='string')invalid('原数据标识无效。');decodeAssetIdentity(input.previousAssetId);}
 for(const revision of [input.taskRevision,input.modelRevision])if(!Number.isSafeInteger(revision)||revision<0)invalid('登记修订号无效。');
 if(!Array.isArray(input.files)||!input.files.length||input.files.length>4)invalid('请选择 1 至 4 个已解析文件。');
 const ids=new Set<string>();
 for(const file of input.files){
  keys(file,['fileId','sheets','includeDocument']);text(file.fileId,100);
  if(ids.has(file.fileId))invalid('不能重复选择文件。');ids.add(file.fileId);
  if(!Array.isArray(file.sheets)||file.sheets.length>100||file.sheets.some(sheet=>typeof sheet!=='string'||!sheet||sheet.length>200||sheet.includes('\0'))||new Set(file.sheets).size!==file.sheets.length||typeof file.includeDocument!=='boolean'||!file.sheets.length&&!file.includeDocument)invalid('请选择有效工作表或正文资料。');
 }
 return structuredClone(input);
}
type RegistrationTask=RecognitionTask&{registrations?:{fingerprint:string;result:ParsedFilesRegistration}[]};

/** Uses the ontology workspace/task lock, authorization, snapshot CAS and receipt in one transaction. */
export class ParsedFileRegistrationRepository {
 constructor(private readonly ontology:OntologyRepository){}
 register(value:unknown):Promise<ParsedFilesRegistration>{
  const input=registrationInput(value),hash=fingerprint(input);
  return this.ontology.withRecognitionTransaction(async(tx,current,scope)=>{
   const [row]=await tx.execute(sql`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${scope.workspaceId} and id=${input.taskId} for update`) as unknown as {payload:RegistrationTask}[];
   if(!row)throw new DomainError('识别任务不存在。',404,'NOT_FOUND');const task=row.payload;
   const prior=task.registrations?.find(receipt=>receipt.result.requestId===input.requestId);
   if(prior){if(prior.fingerprint!==hash)throw new DomainError('同一登记请求标识不能用于不同内容。',409,'IDEMPOTENCY_CONFLICT');return prior.result;}
   assertRevision(task.revision,input.taskRevision);
   assertRevision(current.revision,input.modelRevision);
   if(task.status==='running')throw new DomainError('请先等待或取消当前分析，再登记来源。',409,'TASK_STATE');
   if((task.registrations?.length??0)>=100)throw new DomainError('此任务登记回执数量已达上限，请创建新任务。',422,'REGISTRATION_LIMIT');
   const metadata:RegisteredFileMetadata[]=[],registered:ParsedFilesRegistration['registered']=[],timestamp=new Date().toISOString();
   for(const selected of input.files){
    const file=task.files.find(file=>file.id===selected.fileId);
    if(!file||file.status!=='parsed'||!file.dataSetId)invalid('所选文件尚未完整解析。');
    const dataset=await storedDataSet(tx,scope.workspaceId,file!.dataSetId!);
    if(!dataset||dataset.sha256!==file!.sha256||dataset.metadata.scope!=='original')invalid('完整解析数据集不可用，请重新准备文件。');
    const tables:RegisteredFileMetadata['tables']=[],assets:string[]=[];
    for(const sheet of selected.sheets){
     const table=dataset!.metadata.tables.find(table=>table.sheet===sheet),prepared=file!.tables.find(table=>table.sheet===sheet);
     if(!table||!prepared||table.scope!=='original'||table.headerRow!==prepared.headerRow||table.columnStart!==prepared.columnStart||table.columnCount!==prepared.columnCount)invalid('所选工作表不属于任务当前已准备范围。');
     await assertStoredAssetEnabled(tx,scope.workspaceId,dataset!.id,sheet);
     const [count]=await tx.execute(sql`select count(*)::int as count,min(original_row)::int as first,max(original_row)::int as last from metaontoos_ontology.recognition_data_rows where workspace_id=${scope.workspaceId} and dataset_id=${dataset!.id} and sheet=${sheet}`) as unknown as {count:number;first:number|null;last:number|null}[];
     if(!count||count.count!==table!.dataRowCount||!table!.rows.some(row=>row.row===table!.headerRow))invalid('已保存行不完整，不能登记为完整来源。');
     const selection=task.selections.find(s=>s.fileId===file!.id&&s.sheet===sheet);
     if(prepared!.dataRowCount!==undefined&&prepared!.dataRowCount!==count.count||selection&&(selection.headerRow!==table!.headerRow||selection.columnStart!==undefined&&selection.columnStart!==table!.columnStart||selection.columnEnd!==undefined&&selection.columnEnd!==table!.columnStart+table!.columnCount-1||count.first!==null&&count.first<selection.rowStart||count.last!==null&&count.last>selection.rowEnd))invalid('已保存数据与任务当前有效范围不一致，请重新准备文件。');
     const fields=table!.columns.map(column=>column.name);
     if(!fields.length||new Set(fields).size!==fields.length||fields.some(field=>!field))invalid('工作表字段无效，请重新准备表头。');
     tables.push({sheet,fields,range:{sheet,headerRow:table!.headerRow,rowStart:count.first??table!.headerRow+1,rowEnd:count.last??table!.headerRow,columnStart:table!.columnStart,columnEnd:table!.columnStart+table!.columnCount-1}});
     assets.push(assetIdentity(dataset!.id,'table',sheet));
    }
    if(selected.includeDocument){if(!file!.blocks.length||!dataset!.metadata.blocks.length)invalid('此任务文件没有已保存正文资料。');await assertStoredAssetEnabled(tx,scope.workspaceId,dataset!.id,'','document');assets.push(assetIdentity(dataset!.id,'document',''));}
    if(input.previousAssetId){
     const previous=decodeAssetIdentity(input.previousAssetId),target=assets.find(asset=>{const key=decodeAssetIdentity(asset);return key.kind===previous.kind&&key.sheet===previous.sheet;});
     if(!target)invalid('新版本必须包含原来所选的工作表或正文资料。');
     const createdBy=(scope as {principalId?:string;operatorId?:string}).principalId??(scope as {operatorId?:string}).operatorId??'workbench';
     await tx.execute(sql`insert into metaontoos_data.asset_versions(workspace_id,asset_id,previous_asset_id,created_by) values(${scope.workspaceId},${target},${input.previousAssetId},${createdBy}) on conflict do nothing`);
    }
    metadata.push({taskId:task.id,fileId:file!.id,name:file!.name,dataSetId:dataset!.id,sha256:dataset!.sha256,registeredAt:timestamp,tables});
    registered.push({fileId:file!.id,sourceId:tables.length?fileSourceId(dataset!.id):null,dataSetId:dataset!.id,assetIds:assets,entities:tables.map(table=>({id:table.sheet,sheet:table.sheet,fields:table.fields}))});
   }
   const model=ensureRegisteredFileSources(current.model,metadata),snapshot=isDeepStrictEqual(model,current.model)?current:await this.ontology.persistRecognitionModel(tx,model,current);
   const result:ParsedFilesRegistration={requestId:input.requestId,taskId:task.id,taskRevision:task.revision+1,modelRevision:snapshot.revision,registered};
   task.registrations=[...(task.registrations??[]),{fingerprint:hash,result}];task.revision++;task.updatedAt=timestamp;
   // Registration changes model/task revisions; a saved adoption confirmation must be reviewed again.
   if(task.workflow?.confirmation){delete task.workflow.confirmation;if(task.workflow.status!=='completed')task.workflow.step=3;}
   await tx.execute(sql`update metaontoos_ontology.recognition_tasks set payload=${JSON.stringify(task)}::jsonb,revision=${task.revision} where workspace_id=${scope.workspaceId} and id=${task.id}`);
   return result;
  },'write','write');
 }
}
