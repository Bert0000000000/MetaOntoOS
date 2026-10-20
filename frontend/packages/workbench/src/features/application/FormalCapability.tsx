import React,{createContext,useContext,useEffect,useState} from 'react';
import type {ApplicationCapability,ApplicationService,ApplicationSelection} from '../../contracts/application.mjs';
import type {OntologyModel} from '../../contracts/ontology';
import type {ActionDefinition,FlowDefinition} from '../../contracts/ontology-modeling';
import {formalObjectReleases} from '../../services/object-publication';
export const ApplicationCapabilityContext=createContext<ApplicationService|null>(null);
/** One inspected definition, one exact formal selection. Draft cards never infer authority. */
export function FormalCapability({model,objectId,id,collection}:{model:OntologyModel;objectId:string;id:string;collection:string}){
 const service=useContext(ApplicationCapabilityContext),[result,setResult]=useState<ApplicationCapability|null>(null),[error,setError]=useState('');
 const release=formalObjectReleases(model,objectId).at(-1),actions=release?.snapshot.actions as ActionDefinition[]|undefined,flows=release?.snapshot.flows as FlowDefinition[]|undefined;
 const flow=collection==='flows'?flows?.find(f=>f.id===id):flows?.find(f=>f.steps?.some(s=>s.actionId===id));
 const action=collection==='actions'?actions?.find(a=>a.id===id):actions?.find(a=>flow?.steps.some(s=>s.actionId===a.id));
 const selection:ApplicationSelection|undefined=release&&!release.deleted&&action&&flow?{objectId,version:release.version,actionId:action.id,flowId:flow.id}:undefined;
 const key=JSON.stringify(selection);
 useEffect(()=>{const abort=new AbortController();setResult(null);setError('');if(service&&selection)service.capability(selection,abort.signal).then(r=>{if(!abort.signal.aborted)setResult(r);}).catch(e=>{if(!abort.signal.aborted)setError(e instanceof Error?e.message:'资格读取失败');});return()=>abort.abort();},[service,key]);
 return <section><h3>正式版本能力</h3>{!selection?<p>仅定义：当前无对应正式动作版本。</p>:<p>正式 v{selection.version} · {result?({executable:'可执行（须人工确认）',queryable:'可查询','definition-only':'仅定义',unavailable:'未开放'})[result.status]:error||'正在核验当前账号与已注册 provider…'}{result&&` · ${result.code} · ${result.provider??'无执行 provider'}`}</p>}<p>目录及编辑器显示工作草稿；正式资格由业务服务实时核验。执行入口位于应用中心。</p></section>;
}
