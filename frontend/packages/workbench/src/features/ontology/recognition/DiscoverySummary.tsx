import React from 'react';
import type {RecognitionCandidate,RecognitionTask} from '../../../contracts/recognition.ts';

/** Read-only review of engine proposals; confirmation still uses the existing workflow. */
export function DiscoverySummary({definition,task,objects}:{definition:RecognitionCandidate['definition'];task:RecognitionTask;objects:RecognitionCandidate['definition'][]}){
 const discovery=definition.discovery as any;
 if(discovery?.engine!=='reverse-ontology')return null;
 const properties=Array.isArray(definition.properties)?definition.properties:[];
 const propertyName=(id:string,objectId?:unknown)=>{
  const target=objects.find(object=>object.id===objectId);
  const pool=objectId?(Array.isArray(target?.properties)?target.properties:[]):properties;
  return String(pool.find((property:any)=>property.id===id)?.name??'字段已变更，请重新分析');
 };
 const identity=Array.isArray(discovery.identity)?discovery.identity:undefined;
 const mappings=Array.isArray(discovery.mappings)?discovery.mappings:[];
 const joins=Array.isArray(discovery.joins)?discovery.joins:undefined;
 const findings=Array.isArray(discovery.quality?.findings)?discovery.quality.findings:[];
 return <section className="moo-object-notice" aria-label="数据发现待确认信息">
  <h4>数据发现待确认信息</h4>
  {Array.isArray(discovery.analysisNotes)&&discovery.analysisNotes.length>0&&<details><summary>完整分析说明（{discovery.analysisNotes.length}条）</summary><ul>{discovery.analysisNotes.map((note:string,index:number)=><li key={index}>{note}</li>)}</ul></details>}
  {identity&&<>
   <p><strong>业务身份：</strong>{identity.length?identity.map((id:string)=>propertyName(id)).join(' + '):'尚未找到可靠身份'}（待人工确认）{identity.length>1?'。这是组合身份，本体与映射建议可以保存，但暂不自动建立正式来源绑定。':identity.length===0?'。本体与映射建议可以保存，确定身份后再配置正式来源绑定。':''}</p>
   {discovery.identityReason&&<p>身份依据：{String(discovery.identityReason)}</p>}
   {discovery.grain&&<p>记录粒度：{String(discovery.grain)}</p>}
   <p><strong>来源字段映射：</strong>{!mappings.length&&'没有直接文件映射，不自动建立数据绑定。'}</p>
   {mappings.length>0&&<ul>{mappings.map((mapping:any,index:number)=><li key={index}>{task.files.find(file=>file.id===mapping.fileId)?.name??'来源文件不可用'} / {String(mapping.sheet)}：{(Array.isArray(mapping.bindings)?mapping.bindings:[]).map((binding:any)=>`${propertyName(binding.propertyId)} ← ${binding.sourceField}`).join('；')}</li>)}</ul>}
  </>}
  {joins&&<p><strong>连接字段：</strong>{joins.length?joins.map((join:any)=>`${propertyName(join.sourceProperty,definition.from)} → ${propertyName(join.targetProperty,definition.to)}`).join('；'):'连接尚未明确，请核对后重新分析'}（待人工确认）</p>}
  {joins&&<>
   <p><strong>关系基数：</strong>{discovery.cardinalityStatus==='unresolved'?'尚未确定':String(definition.cardinality||'尚未确定')}（待人工确认）</p>
   {discovery.cardinalityReason&&<p>基数依据：{String(discovery.cardinalityReason)}</p>}
   <p><strong>连接目标：</strong>{discovery.targetSelection==='group'?'目标分组，可能包含多个实体':discovery.targetSelection==='entity'?'目标实体':'目标粒度尚待明确'}（待人工确认）</p>
  </>}
  {(Array.isArray(discovery.warnings)?discovery.warnings:[]).map((warning:string,index:number)=><p key={index}>待核对：{warning}</p>)}
  {findings.length>0&&<><strong>数据诊断：</strong><ul>{findings.map((finding:any,index:number)=><li key={index}>{String(finding.message??'此项需要进一步核对')}</li>)}</ul></>}
 </section>;
}
