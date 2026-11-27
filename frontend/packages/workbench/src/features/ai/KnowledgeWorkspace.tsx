import React,{useEffect,useRef,useState} from 'react';
import type {KnowledgeDocument,KnowledgeDocumentPage,KnowledgeHit,KnowledgeService,KnowledgeSimilarHit,KnowledgeCombinedResult} from '../../contracts/knowledge.ts';
import {loadDataCenterSources,sourceKey,sourceKindLabel,type DataCenterSourceOption} from './data-center-sources.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';

const documentSourceLabel=(kind:KnowledgeDocument['sourceKind']) => kind==='dataset'?'数据集':kind==='asset'?'资产':kind==='file'?'文件':kind==='http'?'接口':'历史手工入库';

/** Knowledge ingest cites a Data Center asset/dataset; search stays lexical plus vectors when configured. */
export function KnowledgeWorkspace({service,sourceLoader=loadDataCenterSources}:{service:KnowledgeService;sourceLoader?:typeof loadDataCenterSources}){
 const {Button,Input}=useWorkbenchUI();
 const [page,setPage]=useState<KnowledgeDocumentPage|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [pageNo,setPageNo]=useState(1);
 const [sources,setSources]=useState<DataCenterSourceOption[]|null>(null),[sourcesError,setSourcesError]=useState(''),[selectedKey,setSelectedKey]=useState('');
 const [title,setTitle]=useState(''),[content,setContent]=useState(''),[busy,setBusy]=useState(false);
 const [query,setQuery]=useState(''),[hits,setHits]=useState<KnowledgeHit[]|null>(null),[searching,setSearching]=useState(false);
 const [similarHits,setSimilarHits]=useState<KnowledgeSimilarHit[]|null>(null),[similaring,setSimilaring]=useState(false);
 const [combined,setCombined]=useState<KnowledgeCombinedResult|null>(null),[combining,setCombining]=useState(false);
 const current=useRef(0);
 async function load(next:number){const seq=++current.current;setLoading(true);setError('');try{const value=await service.list({page:next,pageSize:20});if(current.current===seq){setPage(value);setPageNo(next);}}catch(e){if(current.current===seq)setError(e instanceof Error?e.message:'知识库读取失败。');}finally{if(current.current===seq)setLoading(false);}}
 useEffect(()=>{void load(1);},[service]);
 useEffect(()=>{const abort=new AbortController();setSources(null);setSourcesError('');Promise.resolve().then(()=>sourceLoader(globalThis.fetch,abort.signal)).then(value=>{if(!abort.signal.aborted)setSources(value);},()=>{if(!abort.signal.aborted)setSourcesError('数据中心来源读取失败。知识接入必须选择数据中心来源，请稍后重试。');});return()=>abort.abort();},[sourceLoader]);
 const selected=sources?.find(source=>sourceKey(source)===selectedKey)??null;
 async function ingest(){
  if(busy||!selected)return;setBusy(true);setError('');setNotice('');
  try{const result=await service.ingest({title:title.trim(),content,source:{kind:selected.kind,id:selected.id}});
   setNotice(result.reused?`文档「${result.document.title}」此前已入库，未重复写入。`:`已入库「${result.document.title}」，${result.document.chunkCount} 个切片，来源摘要 ${result.document.sourceDigest?.slice(0,12)??'—'}…`);
   setTitle('');setContent('');setHits(null);setSimilarHits(null);setCombined(null);await load(1);
  }catch(e){setError(e instanceof Error?e.message:'入库失败，当前输入仍保留。');}finally{setBusy(false);}
 }
 async function search(){
  const value=query.trim();if(!value)return;setSearching(true);setError('');
  try{setHits((await service.search(value)).items);}catch(e){setError(e instanceof Error?e.message:'检索失败。');}finally{setSearching(false);}
 }
 async function similarSearch(){
  const value=query.trim();if(!value)return;setSimilaring(true);setError('');
  try{setSimilarHits((await service.similar(value)).items);}catch(e){setError(e instanceof Error?e.message:'语义检索失败，请确认已配置嵌入模型。');}finally{setSimilaring(false);}
 }
 async function combinedSearch(){
  const value=query.trim();if(!value)return;setCombining(true);setError('');
  try{setCombined(await service.combined(value));}catch(e){setError(e instanceof Error?e.message:'组合检索失败。');}finally{setCombining(false);}
 }
 const totalPages=page?.pagination.totalPages??1;
 return <section className="moo-ai-detail moo-knowledge" data-metaontoos-input-bounds>
  <h2>知识库</h2>
  <p className="moo-ai-muted">知识接入必须引用数据中心资产或数据集；入库时记录来源与来源摘要。文档按空行分段、每段最多 800 字切片，同一内容不会重复写入。当前是子串检索，向量检索待嵌入模型选定。</p>
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert" className="moo-ai-error">{error}</p>}
  <div className="moo-knowledge-ingest">
   <label>标题<Input value={title} maxLength={300} placeholder="例如：采购管理制度" onChange={event=>setTitle(event.target.value)}/></label>
   <label>数据中心来源<select aria-label="数据中心来源" value={selectedKey} onChange={event=>setSelectedKey(event.target.value)}>
    <option value="">{sources?'请选择数据中心资产或数据集':'正在读取数据中心来源…'}</option>
    {sources?.map(source=><option key={sourceKey(source)} value={sourceKey(source)}>{sourceKindLabel(source.kind)} · {source.label}（{source.detail}）</option>)}
   </select></label>
   {sourcesError&&<p role="alert" className="moo-ai-error">{sourcesError}</p>}
   {selected&&<p className="moo-ai-muted" data-testid="knowledge-source-selection">已选来源：{sourceKindLabel(selected.kind)} · {selected.label} · {selected.id}</p>}
   <label>正文<textarea rows={8} maxLength={1_000_000} value={content} placeholder="粘贴文档正文；空行分隔段落。" onChange={event=>setContent(event.target.value)}/></label>
   <Button disabled={busy||!selected||!title.trim()||!content.trim()} onClick={()=>void ingest()}>{busy?'正在入库…':'入库并切片'}</Button>
  </div>
  <div className="moo-knowledge-search">
   <Input aria-label="检索知识库" value={query} maxLength={200} placeholder="检索正文或标题" onChange={event=>setQuery(event.target.value)}/>
   <Button disabled={searching||!query.trim()} onClick={()=>void search()}>{searching?'检索中…':'子串检索'}</Button>
   <Button disabled={similaring||!query.trim()} onClick={()=>void similarSearch()}>{similaring?'检索中…':'语义检索'}</Button>
   <Button disabled={combining||!query.trim()} onClick={()=>void combinedSearch()}>{combining?'检索中…':'组合检索'}</Button>
  </div>
  {hits&&<div className="moo-knowledge-hits"><h3>子串检索结果 <span>{hits.length}</span></h3>{hits.length?hits.map(hit=><article key={hit.chunkId}><strong>{hit.title||'（标题不可见）'}</strong><p>{hit.hidden?'正文已按权限隐藏':hit.text}</p></article>):<p className="moo-ai-muted">没有匹配的切片。</p>}</div>}
  {combined&&<div className="moo-knowledge-hits"><h3>组合检索结果 <span>{combined.items.length}</span></h3><p className="moo-ai-muted">词形匹配{combined.semantic.configured?` + 向量（${combined.semantic.model}，${combined.semantic.dimension} 维，${combined.semantic.metric}）`:`未启用：${combined.semantic.reason??'未配置嵌入模型'}`}；每条结果标注命中引擎与原文偏移。</p>{combined.items.length?combined.items.map(hit=><article key={hit.chunkId}><strong>{hit.title||'（标题不可见）'}</strong><p>{hit.hidden?'正文已按权限隐藏':hit.text}</p><small>{hit.matchedBy.includes('lexical')?'词形':''}{hit.matchedBy.includes('semantic')?'向量':''}{hit.distance===null?'':` · 距离 ${hit.distance.toFixed(4)}`}{hit.startOffset===null?'':` · 原文 ${hit.startOffset}-${hit.endOffset}`}</small></article>):<p className="moo-ai-muted">没有可追溯的命中结果。</p>}</div>}
  {similarHits&&<div className="moo-knowledge-hits"><h3>语义检索结果 <span>{similarHits.length}</span></h3>{similarHits.length?similarHits.map(hit=><article key={hit.chunkId}><strong>{hit.title||'（标题不可见）'}</strong><p>{hit.hidden?'正文已按权限隐藏':hit.text}</p><small>距离 {hit.distance.toFixed(4)}</small></article>):<p className="moo-ai-muted">没有可用的向量结果；请确认入库时已配置嵌入模型。</p>}</div>}
  <div className="moo-knowledge-documents">
   <div className="moo-object-section-heading"><h3>已入库文档 <span>{page?.pagination.total??0}</span></h3><div className="moo-knowledge-pager"><Button size="sm" variant="outline" disabled={loading||pageNo<=1} onClick={()=>void load(pageNo-1)}>上一页</Button><span>第 {pageNo} / {totalPages} 页</span><Button size="sm" variant="outline" disabled={loading||pageNo>=totalPages} onClick={()=>void load(pageNo+1)}>下一页</Button></div></div>
   {loading?<p role="status">正在读取知识库…</p>:page?.items.length?<ul className="moo-knowledge-list">{page.items.map(item=><li key={item.id}><strong>{item.title}</strong><span>{item.chunkCount} 个切片 · {documentSourceLabel(item.sourceKind)} · {new Date(item.createdAt).toLocaleString('zh-CN')}</span>{item.sourceRef&&<small>{item.sourceRef}{item.sourceDigest?` · 来源摘要 ${item.sourceDigest.slice(0,12)}…`:' · 历史入库（无来源摘要）'}</small>}</li>)}</ul>:<p className="moo-ai-muted">知识库还没有文档。</p>}
  </div>
 </section>;
}
