import React,{useEffect,useState} from 'react';
import type {OntologySnapshot} from '../../contracts/ontology.ts';
import type {OntologyModelingService} from '../../contracts/ontology-modeling.ts';
import type {LocalObjectSource} from '../../contracts/ontology-local-sources.ts';

export const sourceBindingCount=(source:LocalObjectSource,externalCount:number,localBindingCount=0)=>externalCount+Math.max(localBindingCount,source.storage.status==='available'&&source.storage.definitionRecords>0?1:0);
export function useObjectSource(snapshot:OntologySnapshot|null,service:OntologyModelingService,objectId?:string){
  const [state,setState]=useState<{revision:number;objectId:string;source?:LocalObjectSource;error?:string}|null>(null);
  useEffect(()=>{
    if(!snapshot||!objectId)return;
    const abort=new AbortController(),revision=snapshot.revision;setState(null);
    service.localSources(objectId,abort.signal).then(result=>{if(!abort.signal.aborted)setState({revision,objectId,...(result.revision===revision&&result.objectId===objectId&&result.objects[0]?.objectId===objectId?{source:result.objects[0]}:{error:'来源信息已变化，请刷新本体定义。'})});}).catch(error=>{if(!abort.signal.aborted)setState({revision,objectId,error:error instanceof Error?error.message:'本地来源暂不可读取。'});});
    return()=>abort.abort();
  },[service,snapshot?.revision,objectId]);
  const current=state?.revision===snapshot?.revision&&state?.objectId===objectId?state:null;
  return {source:current?.source,error:current?.error,loading:Boolean(objectId&&!current)};
}
export function ObjectSourceDescription({source,error,loading,externalNames}:{source?:LocalObjectSource;error?:string;loading:boolean;externalNames:string[]}){
  if(loading)return <p role="status">正在读取本地来源…</p>;
  if(error||!source)return <p role="alert" className="moo-object-error">{error||'本地来源暂不可读取。'}</p>;
  return <><p>本地本体库：{source.storage.objectKey} · <code>{source.storage.table}</code> · {source.propertyCount} 个字段。</p>{source.files.length>0&&<p>关联文件：{[...new Set(source.files.map(file=>`${file.name}${(file.tableSheets??file.tables.map(table=>table.sheet)).length?'（'+(file.tableSheets??file.tables.map(table=>table.sheet)).join('、')+'）':''}`))].join('、')}。</p>}{externalNames.length>0&&<p>外部数据源映射：{externalNames.join('、')}。</p>}</>;
}
