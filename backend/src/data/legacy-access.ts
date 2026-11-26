import {sql} from 'drizzle-orm';
import type {RuntimeConfig} from '../config.ts';
import type {OntologyTransaction} from '../ontology/repository.ts';
import type {SharedState} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import {DomainError} from '../ontology/domain.ts';
import {dataPermission} from './domain.ts';

/** Legacy ontology/recognition envelopes carry originals or immutable row samples.
 * Until they support a column projection, require complete data access rather than
 * returning values behind a partially authorized data page. */
export async function requireFullDataAccess(tx:OntologyTransaction,config:RuntimeConfig,action:'read'|'write'='read'):Promise<void>{
  const [row]=await tx.execute(sql`select state from metaontoos_shared.workspaces where id=${config.workspaceId} for key share`) as unknown as {state:SharedState}[];
  if(!row)throw new DomainError('共享授权尚未初始化。',503,'AUTHORIZATION_UNAVAILABLE');
  const access=dataPermission(row.state,config,action);
  if(access.hiddenFields.length)throw new DomainError('此来源接口包含原始样本，需要完整数据读取权限；受限字段请在数据中心查看。',403,'DATA_FULL_READ_REQUIRED');
}

/** Detect the known fact-bearing parts of retained snapshots and result envelopes. */
export function includesLegacyData(value:unknown):boolean{
  const pending:unknown[]=[value],seen=new Set<object>();
  while(pending.length){
    const item=pending.pop();if(!item||typeof item!=='object'||seen.has(item))continue;
    if(ArrayBuffer.isView(item)||item instanceof ArrayBuffer)return true;
    seen.add(item);if(seen.size>100000)return true;
    if(Array.isArray(item)){for(const entry of item)pending.push(entry);continue;}
    const object=item as Record<string,unknown>;
    if(Array.isArray(object.records)&&object.records.length||Array.isArray(object.excerpts)&&object.excerpts.length)return true;
    if(Array.isArray(object.rows)&&object.rows.some(row=>row&&typeof row==='object'&&'values' in row))return true;
    if(Array.isArray(object.files)&&object.files.some(file=>file&&typeof file==='object'&&'sha256' in file))return true;
    for(const entry of Object.values(object))pending.push(entry);
  }
  return false;
}
