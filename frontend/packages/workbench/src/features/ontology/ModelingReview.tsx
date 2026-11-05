import React from 'react';
import type { ModelingDiff,PublicationCheck } from '../../contracts/ontology-modeling.ts';
import type { OntologyModel } from '../../contracts/ontology.ts';
import { isRecord } from '../../services/modeling-helpers.ts';
import { DRAFT_SEMANTIC_VERSION,formalObjectReleases } from '../../services/object-publication.ts';
const displayValue=(v:unknown):string=>v===null?'空值':v===undefined?'未提供':typeof v==='object'?JSON.stringify(v):String(v);
function readableDefinition(value:unknown,model?:OntologyModel):unknown{
  if(value===DRAFT_SEMANTIC_VERSION)return '草稿（随本体发布）';
  if(typeof value==='string'&&value.startsWith('ontology:')){
    try{const [,id,version]=value.split(':');if(!id||!version)return '本体冻结副本';const ownerId=decodeURIComponent(id),ownerVersion=decodeURIComponent(version);return `${model?.working.objects.find(item=>item.id===ownerId)?.name||(model?formalObjectReleases(model,ownerId).at(-1)?.objectName:null)||ownerId} v${ownerVersion}`;}catch{return '本体冻结副本';}
  }
  if(Array.isArray(value))return value.map(item=>readableDefinition(item,model));
  if(isRecord(value))return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,readableDefinition(item,model)]));
  return value;
}
export function DefinitionDiff({diff,model}:{diff:ModelingDiff[];model?:OntologyModel}){return diff.length?<div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr><th>字段 / 行</th><th>原值</th><th>目标值</th></tr></thead><tbody>{diff.map((d,i)=><tr key={i}><td>{d.path}</td><td>{displayValue(readableDefinition(d.before,model))}</td><td>{displayValue(readableDefinition(d.after,model))}</td></tr>)}</tbody></table></div>:<p>未发现字段差异。</p>;}
export function ModelingReview({check,model}:{check:PublicationCheck;model?:OntologyModel}){return <section><h3>核对结果 · 修订 {check.revision}</h3><p>{check.canPublish?'核对满足提交条件。':'存在阻止提交的问题。'}{check.breaking?' 本次变更包含兼容性破坏，须明确确认。':''}</p>{check.errors.length>0&&<><h4>阻止项</h4><ul className="moo-object-error">{check.errors.map((v,i)=><li key={i}>{v.message} <small>{v.path} · {v.code}</small></li>)}</ul></>}{check.warnings.length>0&&<><h4>待人工核对</h4><ul>{check.warnings.map((v,i)=><li key={i}>{v.message} <small>{v.path} · {v.code}</small></li>)}</ul></>}<h4>引用影响</h4>{check.impacts.length?<ul>{check.impacts.map((v,i)=><li key={i}>{v.name} · {v.message}</li>)}</ul>:<p>没有报告消费者影响。</p>}<h4>变更字段</h4><DefinitionDiff model={model} diff={check.diff}/></section>;}
