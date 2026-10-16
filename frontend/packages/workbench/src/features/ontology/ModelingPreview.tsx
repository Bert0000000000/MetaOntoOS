import { NativeSelect } from '../../ui/NativeSelect';
import React,{useEffect,useRef,useState} from 'react';
import type { OntologyObject,OntologySnapshot } from '../../contracts/ontology.ts';
import type { DataPreviewResult,OntologyModelingService } from '../../contracts/ontology-modeling.ts';
import { isRecord,records } from '../../services/modeling-helpers.ts';
import { formalObjectReleases } from '../../services/object-publication.ts';
import { Field,useWorkbenchUI } from '../../ui/WorkbenchUI';
import {LocalDataRecords} from './LocalDataRecords';
import type {LoadLocalPreviewPage} from './LocalPreviewTable';
export const previewStatusNames:Record<string,string>={available:'可读取',empty:'来源没有记录',unavailable:'来源不可用','missing-field':'映射字段缺失',unpublished:'尚无正式发布版本',unbound:'尚无来源绑定','object-missing':'该版本不包含此对象'};
export const displayValue=(v:unknown):string=>v===null?'空值':v===undefined?'未提供':typeof v==='object'?JSON.stringify(v):String(v);
export function ModelingPreview({snapshot,object,service,loadSnapshot,onSnapshot}:{snapshot:OntologySnapshot;object:OntologyObject;service:OntologyModelingService;loadSnapshot:(signal?:AbortSignal)=>Promise<OntologySnapshot>;onSnapshot:(value:OntologySnapshot)=>void}){
  const {Button}=useWorkbenchUI(),[mode,setMode]=useState<'local'|'published'|'draft'>('local'),[version,setVersion]=useState(''),[attempt,retry]=useState(0);
  const [result,setResult]=useState<DataPreviewResult|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
  const refreshAbort=useRef<AbortController|null>(null),previewAbort=useRef<AbortController|null>(null);
  useEffect(()=>()=>refreshAbort.current?.abort(),[]);
  useEffect(()=>{setVersion('');},[object.id]);
  async function refreshDefinitions(){
    refreshAbort.current?.abort();previewAbort.current?.abort();const abort=new AbortController();refreshAbort.current=abort;setLoading(true);setResult(null);setError('');
    try{const latest=await loadSnapshot(abort.signal);if(!abort.signal.aborted){onSnapshot(latest);retry(v=>v+1);}}
    catch(e){if(!abort.signal.aborted)setError(e instanceof Error?e.message:'读取模型定义失败');}
    finally{if(!abort.signal.aborted)setLoading(false);}
  }
  useEffect(()=>{const abort=new AbortController();previewAbort.current=abort;setLoading(true);setResult(null);setError('');service.preview({objectId:object.id,mode,...(mode==='local'?{pagination:{page:1,pageSize:20}}:{}),...(mode==='published'&&version?{version}:{} )},abort.signal).then(value=>{if(!abort.signal.aborted)setResult(value);}).catch(e=>{if(!abort.signal.aborted)setError(e instanceof Error?e.message:'读取预览失败');}).finally(()=>{if(!abort.signal.aborted)setLoading(false);});return ()=>abort.abort();},[service,object.id,mode,version,attempt,snapshot.revision]);
  return <section className="moo-modeling-panel"><h2>数据预览</h2>{mode==='local'?<p>读取系统保存的关联原文件及解析数据，无需先发布本体或额外创建来源映射。</p>:<><p>正式预览读取所选发布版本的来源映射；草稿预览核对当前已保存映射。</p><p>各来源并列展示，不执行识别合并、取值表达式或外部业务写入。</p></>}<div className="moo-modeling-fields"><Field label="预览方式"><NativeSelect value={mode} onChange={e=>setMode(e.target.value as typeof mode)}><option value="local">本地数据预览</option><option value="published">正式发布本体</option><option value="draft">草稿映射预览</option></NativeSelect></Field>{mode==='published'&&<Field label="本体对象版本"><NativeSelect value={version} onChange={e=>setVersion(e.target.value)}><option value="">该本体最新正式版本</option>{formalObjectReleases(snapshot.model,object.id).map(r=><option key={JSON.stringify([r.objectId,r.version])} value={r.version}>v{r.version}{r.deleted?' · 已删除':''}</option>)}</NativeSelect></Field>}</div><Button onClick={()=>retry(v=>v+1)} disabled={loading}>重新读取预览</Button><Button disabled={loading} onClick={()=>void refreshDefinitions()}>刷新本体定义并重新读取</Button>{loading&&<p aria-busy="true">正在读取来源数据…</p>}{error&&<p role="alert" className="moo-object-error">接口读取失败：{error}</p>}{result&&<PreviewRecords snapshot={snapshot} object={object} result={result} loadLocalPage={(pagination,signal)=>service.preview({objectId:object.id,mode:'local',pagination},signal)}/>}</section>;
}

export function PreviewRecords({snapshot,object,result,loadLocalPage}:{snapshot:OntologySnapshot;object:OntologyObject;result:DataPreviewResult;loadLocalPage?:LoadLocalPreviewPage}){
  if(result.revision!==snapshot.revision)return <p role="alert" className="moo-object-error">预览修订 {result.revision} 与当前模型修订 {snapshot.revision} 不一致，定义暂不可用。请刷新模型定义并重新读取。</p>;
  if(result.objectId!==object.id)return <p role="alert" className="moo-object-error">预览对象与当前对象不一致，定义暂不可用。请重新读取。</p>;
  if(result.mode==='local')return result.localData?.objectId===object.id?<LocalDataRecords data={result.localData} message={result.message} revision={result.revision} loadPage={loadLocalPage}/>:<p role="alert" className="moo-object-error">本地预览对象与当前对象不一致，请重新读取。</p>;
  if(result.status==='unpublished'||result.status==='object-missing')return <p role="status"><strong>{previewStatusNames[result.status]}</strong> · {result.message}</p>;
  const selectedModel=result.mode==='published'?formalObjectReleases(snapshot.model,result.objectId).find(r=>r.version===result.modelVersion&&!r.deleted)?.snapshot:snapshot.model.working;
  const schema=records(selectedModel?.objects).find(o=>o.id===result.objectId);
  if(!schema||!Array.isArray(schema.properties)||!schema.properties.every(p=>isRecord(p)&&typeof p.id==='string'&&typeof p.name==='string'))return <p role="alert" className="moo-object-error">所选{result.mode==='published'?'正式版本':'草稿修订'}的对象属性定义暂不可用。请刷新模型定义并重新读取。</p>;
  const properties=schema.properties as {id:string;name:string}[];
  const missingProperty=(bindingId:string,propertyId:string,missingFields:string[])=>records(records(selectedModel?.bindings).find(b=>b.id===bindingId&&b.objectId===result.objectId)?.mappings).some(m=>m.propertyId===propertyId&&typeof m.sourceField==='string'&&missingFields.includes(m.sourceField));
  return <><p role="status"><strong>{previewStatusNames[result.status]}</strong> · {result.message}</p><p>本体版本：{result.mode==='draft'?'已保存草稿（未发布）':`正式 v${result.modelVersion??'未发布'}`} · 修订 {result.revision}</p>{result.sources.map(source=><article className="moo-modeling-card" key={source.bindingId}><h3>{source.sourceName}{source.example&&<span className="moo-object-tag">示例来源副本</span>}</h3><p>源实体：{source.sourceEntity} · {previewStatusNames[source.status]}</p><p>{source.message}</p><p className="moo-object-muted">来源更新时间：{source.sourceUpdatedAt||'未记录更新时间'}</p>{source.missingFields.length>0&&<p className="moo-object-error">缺失字段：{source.missingFields.join('、')}</p>}{source.rows.length>0&&<div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr><th>来源记录标识</th><th>记录更新时间</th>{properties.map(p=><th key={p.id}>{p.name}</th>)}</tr></thead><tbody>{source.rows.map(row=><tr key={row.recordId}><td>{row.recordId}</td><td>{row.updatedAt||'未记录更新时间'}</td>{properties.map(p=><td key={p.id}>{missingProperty(source.bindingId,p.id,row.missingFields)?'字段缺失':Object.hasOwn(row.values,p.id)?displayValue(row.values[p.id]):'未映射'}</td>)}</tr>)}</tbody></table></div>}</article>)}</>;
}
