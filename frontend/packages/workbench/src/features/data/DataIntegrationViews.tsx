import React from 'react';
import type {DataColumn} from '../../contracts/data.ts';
import type {DataContractChange,DataContractComparison,DataDataset,DataQualityPolicy,DataQualityRuleType,DataSloKind,DataSloStatus} from '../../contracts/data-integration.ts';
const qualityErrorCodes=new Set(['QUALITY_GATE_FAILED','QUALITY_NOT_EVALUATED','QUALITY_RUN_REQUIRED','QUALITY_RUN_UNAVAILABLE','QUALITY_RUN_STRUCTURE_MISMATCH','QUALITY_RULES_EMPTY','QUALITY_RULES_REQUIRED','QUALITY_REFERENCE_UNAVAILABLE','QUALITY_CHECK_TOO_LARGE','SLO_CONFIG_REQUIRED','SLO_CONFIG_EMPTY']);
export function integrationError(reason: unknown): string {
  const failure=reason as {status?:number;code?:string};
  let message:string;
  if(failure?.code==='DATA_ORIGIN_NOT_APPROVED')message='该 HTTP 目标尚未获准。请由管理员在数据网络配置中批准目标后重试。';
  else if(failure?.status===401)message='登录已失效，请重新登录。当前输入仍保留。';
  else if(failure?.status===403)message='当前账号没有此操作需要的数据权限，或来源凭据与网络目标未获准。';
  else message=reason instanceof Error ? reason.message : '数据集成服务暂不可用，请重试。';
  return failure?.code&&qualityErrorCodes.has(failure.code)&&!message.includes(failure.code)?message+'（'+failure.code+'）':message;
}
/** A breaking contract error is the only failure that offers an explicit approval action. */
export function breakingContractMessage(reason: unknown): string|undefined {
  const failure=reason as {code?:string;message?:string};
  if(failure?.code!=='CONTRACT_BREAKING_REQUIRES_APPROVAL')return undefined;
  return (failure.message||'数据契约检测到破坏性结构变更，需要显式批准。')+'（CONTRACT_BREAKING_REQUIRES_APPROVAL）';
}
export function contractResultLabel(value:DataContractComparison['result']|undefined):string {
  return ({UNCHANGED:'未变更',COMPATIBLE:'兼容变更',BREAKING:'破坏性变更'} as Record<string,string>)[value??'']??'未比较';
}
export function contractChangeText(change:DataContractChange):string {
  return change.message+(change.noted?'（已记录提醒）':'');
}
export function contractSummary(check:DataContractComparison|undefined):string {
  if(!check)return '尚未比较';
  return contractResultLabel(check.result)+(check.changes.length?' · '+check.changes.length+' 项变更':'');
}
export const qualityRuleTypeLabel=(type:DataQualityRuleType):string=>({
  missing:'必填',duplicate:'重复记录',format:'格式',range:'范围',unique:'唯一',reference:'引用完整性',
} as Record<string,string>)[type]??type;
export const qualityStatusLabel=(status:string):string=>({passed:'通过',failed:'未通过',warning:'提醒',pending:'未评估'} as Record<string,string>)[status]??status;
export const qualityPolicyLabel=(policy:DataQualityPolicy|undefined):string=>({off:'关闭',warn:'提醒（不阻断）',block:'阻断同步'} as Record<string,string>)[policy??'off']??'关闭';
/** Contract ids are JSON Pointers for HTTP datasets and column names for PostgreSQL datasets. */
export function qualityColumnLabel(dataset:Pick<DataDataset,'fields'|'postgres'>,id:string):string {
  if(dataset.postgres)return dataset.fields.find(field=>field.path.slice(1)===id)?.name??id;
  if(id==='(root)')return dataset.fields.find(field=>field.path==='')?.name??'根值';
  return dataset.fields.find(field=>field.path===id)?.name??id;
}
/** Quality failures keep the stable server error code visible next to the human message. */
export function qualityErrorMessage(reason:unknown):string {
  const code=(reason as {code?:string})?.code,message=integrationError(reason);
  return code&&!message.includes(code)?message+'（'+code+'）':message;
}
export const sloMetricLabel=(kind:DataSloKind):string=>({freshness:'新鲜度',volume:'行数',schema:'结构',quality:'质量'} as Record<DataSloKind,string>)[kind]??kind;
/** `unknown` is deliberately not "通过": it means the evidence for the check does not exist yet. */
export const sloStatusLabel=(status:DataSloStatus):string=>({pass:'通过',fail:'未通过',unknown:'未评估'} as Record<DataSloStatus,string>)[status]??status;
export function sloErrorMessage(reason:unknown):string {
  const code=(reason as {code?:string})?.code,message=integrationError(reason);
  return code&&['SLO_CONFIG_REQUIRED','SLO_CONFIG_EMPTY'].includes(code)&&!message.includes(code)?message+'（'+code+'）':message;
}
export function IntegrationRows({columns,rows,caption,empty='本次读取成功，结果没有记录。'}:{columns:DataColumn[];rows:{row:number;values:string[]}[];caption:string;empty?:string}) {
  if(!rows.length)return <div className="moo-data-empty"><h3>本次结果为空</h3><p>{empty}</p></div>;
  if(!columns.length)return <p className="moo-data-scope">当前字段按权限隐藏，记录值不可见。</p>;
  return <div className="moo-data-table-scroll" tabIndex={0} aria-label="接口记录，可横向滚动"><table className="moo-data-table moo-data-records"><caption>{caption}</caption><thead><tr><th scope="col">记录序号</th>{columns.map(c=><th scope="col" key={c.id}>{c.name}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.row}><td>{r.row}</td>{r.values.map((v,i)=><td key={columns[i].id}>{v}</td>)}</tr>)}</tbody></table></div>;
}
export const integrationRunStatus=(value:string)=>({pending:'等待运行',running:'正在读取',succeeded:'已成功',failed:'失败',cancelled:'已取消',interrupted:'已中断'} as Record<string,string>)[value]??value;
export const activeRun=(value:string)=>value==='pending'||value==='running';
export const validPointer=(value:string)=>(value===''||value.startsWith('/'))&&!/~(?![01])/.test(value);
