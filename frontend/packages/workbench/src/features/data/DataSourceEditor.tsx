import React,{useEffect,useId,useRef,useState} from 'react';
import type {DataHttpAuth,DataHttpConfig,DataHttpPagination,DataHttpSource,DataHttpSourceInput,DataIntegrationService,DataJson,DataSourceList,DataSourceOperation,DataSourceOperationInputField} from '../../contracts/data-integration.ts';
import {Field,useWorkbenchUI} from '../../ui/WorkbenchUI';
import {NativeSelect} from '../../ui/NativeSelect';
import {integrationError,validPointer} from './DataIntegrationViews';

const initial:DataHttpSourceInput={name:'',description:'',status:'active',config:{url:'',method:'GET',query:{},body:null,auth:{kind:'none'},recordsPath:'',keyPath:'',pagination:{kind:'none'}}};
const cloneOperation=(operation:DataSourceOperation):DataSourceOperation=>({...operation,...(operation.input?{input:Object.fromEntries(Object.entries(operation.input).map(([key,field])=>[key,{...field,...(field.enum?{enum:[...field.enum]}:{})}]))}:{})});
const operationId=()=>'op_'+crypto.randomUUID().replaceAll('-','').slice(0,8).toLowerCase();
export function DataSourceEditor({service,source,options,onSaved,onClose}:{service:DataIntegrationService;source?:DataHttpSource;options:DataSourceList;onSaved:(source:DataHttpSource)=>void;onClose:()=>void}) {
  const {Button,Input,Modal}=useWorkbenchUI(),formId=useId();
  const [draft,setDraft]=useState<DataHttpSourceInput>(()=>source?{name:source.name,description:source.description,status:source.status,config:source.config}:initial);
  const [operations,setOperations]=useState<DataSourceOperation[]>(()=>source?.operations?.map(cloneOperation)??[]);
  const [inputDrafts,setInputDrafts]=useState<Record<string,string>>(()=>Object.fromEntries((source?.operations??[]).map(operation=>[operation.id,JSON.stringify(operation.input??{},null,2)])));
  const [query,setQuery]=useState(()=>JSON.stringify(source?.config.query??{},null,2)),[body,setBody]=useState(()=>JSON.stringify(source?.config.body??null,null,2));
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false),[latest,setLatest]=useState<DataHttpSource|null>(null),[forbidden,setForbidden]=useState(false);
  const request=useRef<AbortController|null>(null),association=useRef<{signature:string;id:string}|null>(null);
  useEffect(()=>()=>request.current?.abort(),[service,source?.id]);
  const change=<K extends keyof DataHttpSourceInput>(key:K,value:DataHttpSourceInput[K])=>setDraft(v=>({...v,[key]:value}));
  const configure=<K extends keyof DataHttpConfig>(key:K,value:DataHttpConfig[K])=>setDraft(v=>({...v,config:{...v.config,[key]:value}}));
  const paginate=(value:DataHttpPagination)=>configure('pagination',value);
  function addOperation(){
    if(operations.length>=20)return;
    const id=operationId(),created:DataSourceOperation={id,name:'新操作',method:'GET',path:'/',idempotency:'requestId'};
    setOperations(current=>[...current,created]);setInputDrafts(current=>({...current,[id]:'{}'}));
  }
  function updateOperation(index:number,patch:Partial<DataSourceOperation>){setOperations(current=>current.map((operation,position)=>position===index?{...operation,...patch}:operation));}
  function removeOperation(index:number){const removed=operations[index];setOperations(current=>current.filter((_operation,position)=>position!==index));if(removed)setInputDrafts(current=>{const next={...current};delete next[removed.id];return next;});}
  function parseOperations():DataSourceOperation[]{
    return operations.map(operation=>{
      let schema:unknown;try{schema=JSON.parse(inputDrafts[operation.id]??'{}');}catch{throw new Error('操作 '+operation.name+' 的输入参数不是有效 JSON。');}
      if(!schema||typeof schema!=='object'||Array.isArray(schema))throw new Error('操作 '+operation.name+' 的输入参数必须是一个 JSON 对象。');
      for(const [key,field] of Object.entries(schema as Record<string,unknown>))if(!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(key)||!field||typeof field!=='object'||Array.isArray(field)||!['string','number','boolean'].includes(String((field as {type?:unknown}).type)))throw new Error('操作 '+operation.name+' 的输入字段 '+key+' 声明无效。');
      if(!operation.name.trim())throw new Error('请填写操作名称。');
      if(!operation.path.startsWith('/')||/[?#\\\s]/.test(operation.path))throw new Error('操作路径必须以 / 开头，且不能包含查询串、片段、反斜杠或空格。');
      const input=Object.keys(schema).length?schema as Record<string,DataSourceOperationInputField>:undefined;
      return {...operation,name:operation.name.trim(),...(input?{input}:{input:undefined})};
    });
  }
  async function readLatest() {
    if(busy||!source)return;request.current?.abort();const abort=new AbortController();request.current=abort;setBusy(true);setError('');
    try{const result=await service.sources(abort.signal);if(abort.signal.aborted)return;const found=result.items.find(s=>s.id===source.id);setLatest(found??null);setForbidden(!result.canManage);setError(found?'最新来源已读取，当前输入保留。请核对后明确再次保存。':'该来源已不可见，当前输入仍保留。');}
    catch(reason){if(!abort.signal.aborted)setError(integrationError(reason));}finally{if(!abort.signal.aborted)setBusy(false);}
  }
  async function save() {
    if(busy||forbidden||!options.canManage||conflict&&!latest)return;
    let input:DataHttpSourceInput;
    try{
      const parsedQuery:unknown=JSON.parse(query),parsedBody:DataJson=JSON.parse(body);
      if(!parsedQuery||typeof parsedQuery!=='object'||Array.isArray(parsedQuery)||!Object.values(parsedQuery).every(v=>typeof v==='string'))throw new Error('查询参数需要填写值为字符串的 JSON 对象。');
      if(!draft.name.trim()||draft.name.trim().length>120||draft.description.length>2000)throw new Error('请填写 120 字以内的来源名称，说明最多 2000 字。');
      if(!validPointer(draft.config.recordsPath)||!validPointer(draft.config.keyPath))throw new Error('记录和源键路径需要使用 JSON Pointer，例如 /data/items；空路径选择根。');
      const url=new URL(draft.config.url);if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw new Error('URL 仅填写 HTTP 资源路径；查询参数单独配置，凭据从共享配置选择。');
      const parsedOperations=parseOperations();
      input={...draft,name:draft.name.trim(),config:{...draft.config,url:url.href,query:parsedQuery as Record<string,string>,body:draft.config.method==='GET'?null:parsedBody},...(parsedOperations.length?{operations:parsedOperations}:{operations:undefined})};
    }catch(reason){setError(integrationError(reason));return;}
    request.current?.abort();const abort=new AbortController();request.current=abort;setBusy(true);setError('');
    try{let result:DataHttpSource;if(source)result=await service.saveSource(source.id,{...input,revision:latest?.revision??source.revision},abort.signal);else{const signature=JSON.stringify(input);if(association.current?.signature!==signature)association.current={signature,id:crypto.randomUUID()};result=await service.createSource({...input,requestId:association.current.id},abort.signal);}if(!abort.signal.aborted)onSaved(result);}
    catch(reason){if(abort.signal.aborted)return;const failure=reason as {status?:number};if(failure.status===409){setConflict(true);setLatest(null);setError('来源配置已变化，输入已保留。请先核对最新来源，再明确保存。');}else setError(integrationError(reason));}
    finally{if(!abort.signal.aborted)setBusy(false);}
  }
  const pagination=draft.config.pagination,auth=draft.config.auth;
  let origin='';try{origin=new URL(draft.config.url).origin;}catch{}
  const close=()=>{request.current?.abort();onClose();};
  return <Modal open title={source?'编辑 HTTP 来源':'新建 HTTP 来源'} closeLabel="关闭来源配置" description="登记只读 JSON 接口，认证引用共享配置中的数据凭据。保存后需检查来源。" className="moo-data-modal moo-data-integration-modal" contentClassName="moo-data-modal-content" onClose={close} footer={<div className="moo-data-editor-actions"><Button onClick={close}>取消</Button>{conflict&&<Button disabled={busy} onClick={()=>void readLatest()}>核对最新来源</Button>}<Button type="submit" form={formId} variant="primary" disabled={busy||forbidden||!options.canManage||conflict&&!latest}>{busy?'正在保存…':conflict&&latest?'按最新修订再次保存':'保存来源'}</Button></div>}>
    <form id={formId} className="moo-data-editor" onSubmit={e=>{e.preventDefault();void save();}}>
      {error&&<p role="alert" className="moo-data-error">{error}</p>}{latest&&<div className="moo-data-latest"><strong>最新来源：{latest.name}</strong><p>修订 {latest.revision} · {latest.config.url}</p><p>{latest.description}</p></div>}
      <Field label="来源名称"><Input name="source-name" required maxLength={120} value={draft.name} onChange={e=>change('name',e.target.value)}/></Field>
      <Field label="来源说明"><textarea name="source-description" rows={2} maxLength={2000} value={draft.description} onChange={e=>change('description',e.target.value)}/></Field>
      <div className="moo-data-form-grid"><Field label="HTTP 方法"><NativeSelect name="source-method" value={draft.config.method} onChange={e=>configure('method',e.target.value as 'GET'|'POST')}><option value="GET">GET 读取</option><option value="POST">只读 POST 查询</option></NativeSelect></Field><Field label="状态"><NativeSelect name="source-status" value={draft.status} onChange={e=>change('status',e.target.value as 'active'|'disabled')}><option value="active">启用</option><option value="disabled">停用</option></NativeSelect></Field></div>
      {draft.config.method==='POST'&&<p className="moo-data-scope">仅配置管理员明确批准的只读查询接口。业务写入由应用操作管理。</p>}
      <Field label="资源 URL" hint="不含查询串、片段、用户名或密码。"><Input name="source-url" type="url" required value={draft.config.url} onChange={e=>configure('url',e.target.value)}/></Field>
      {origin&&!options.allowedOrigins.includes(origin)&&<p className="moo-data-scope">此目标尚未在数据网络策略中批准。可以保存配置；检查与运行仍会被拒绝。</p>}
      <Field label="固定查询参数（JSON）" hint={'例如 {"status":"active"}；分页参数由下方配置。'}><textarea name="source-query" rows={3} value={query} onChange={e=>setQuery(e.target.value)}/></Field>
      {draft.config.method==='POST'&&<Field label="固定 JSON 请求体"><textarea name="source-body" rows={4} value={body} onChange={e=>setBody(e.target.value)}/></Field>}
      <Field label="认证方式"><NativeSelect name="source-auth" value={auth.kind} onChange={e=>configure('auth',e.target.value==='none'?{kind:'none'}:e.target.value==='bearer'?{kind:'bearer',credentialRef:''}:{kind:'header',credentialRef:'',headerName:'X-API-Key'})}><option value="none">无认证</option><option value="bearer">Bearer 凭据</option><option value="header">API Key 请求头</option></NativeSelect></Field>
      {auth.kind!=='none'&&<Field label="共享数据凭据" hint="凭据值由服务端发送；这里仅选择引用。"><NativeSelect name="source-credential" required value={auth.credentialRef} onChange={e=>configure('auth',{...auth,credentialRef:e.target.value})}><option value="">选择共享凭据</option>{options.credentials.map(c=><option key={c.id} value={c.id}>{c.name} · 版本 {c.version}</option>)}</NativeSelect></Field>}
      {auth.kind==='header'&&<Field label="API Key 请求头名称"><Input name="source-header" required value={auth.headerName} onChange={e=>configure('auth',{...auth,headerName:e.target.value} as DataHttpAuth)}/></Field>}
      <Field label="记录数组路径" hint="JSON Pointer，例如 /data/items；根数组留空。"><Input name="source-records-path" value={draft.config.recordsPath} onChange={e=>configure('recordsPath',e.target.value)}/></Field>
      <Field label="源内记录键路径" hint="相对每条记录的 JSON Pointer，例如 /id。"><Input name="source-key-path" value={draft.config.keyPath} onChange={e=>configure('keyPath',e.target.value)}/></Field>
      <Field label="分页方式"><NativeSelect name="source-pagination" value={pagination.kind} onChange={e=>paginate(e.target.value==='none'?{kind:'none'}:e.target.value==='cursor'?{kind:'cursor',parameter:'cursor',sizeParameter:'limit',size:100,nextCursorPath:'/nextCursor'}:{kind:e.target.value as 'page'|'offset',parameter:e.target.value==='page'?'page':'offset',sizeParameter:'limit',size:100,start:e.target.value==='page'?1:0})}><option value="none">单响应（仅覆盖此请求范围）</option><option value="page">页码</option><option value="offset">偏移</option><option value="cursor">游标</option></NativeSelect></Field>
      {pagination.kind!=='none'&&<><div className="moo-data-form-grid"><Field label="页码／游标参数"><Input name="source-page-parameter" required value={pagination.parameter} onChange={e=>paginate({...pagination,parameter:e.target.value})}/></Field><Field label="页大小参数"><Input name="source-size-parameter" required value={pagination.sizeParameter} onChange={e=>paginate({...pagination,sizeParameter:e.target.value})}/></Field></div><Field label="每页大小（1–100）"><Input name="source-page-size" type="number" min={1} max={100} required value={pagination.size} onChange={e=>paginate({...pagination,size:Number(e.target.value)})}/></Field>{pagination.kind==='page'&&<Field label="起始页码"><NativeSelect name="source-page-start" value={pagination.start} onChange={e=>paginate({...pagination,start:Number(e.target.value)})}><option value={0}>0</option><option value={1}>1</option></NativeSelect></Field>}{pagination.kind==='cursor'&&<Field label="下一游标路径" hint="相对完整响应的 JSON Pointer。"><Input name="source-next-cursor" value={pagination.nextCursorPath} onChange={e=>paginate({...pagination,nextCursorPath:e.target.value})}/></Field>}</>}
      <section className="moo-data-source-operations-editor">
        <div className="moo-data-editor-section-head"><h3>源操作</h3><Button type="button" size="sm" variant="outline" disabled={operations.length>=20} onClick={addOperation}>添加操作</Button></div>
        <p className="moo-data-muted">操作只能调用固定 origin + 固定路径的 GET/POST；调用方不能自定义 URL、方法或请求头。声明随来源保存。</p>
        {!operations.length&&<p className="moo-data-muted">尚未声明源操作；保存后可在来源详情调用。</p>}
        {operations.map((operation,index)=><fieldset className="moo-data-operation-editor" key={operation.id}>
          <legend>{operation.name||'未命名操作'}</legend>
          <div className="moo-data-form-grid"><Field label="操作名称"><Input name={'operation-name-'+index} maxLength={120} value={operation.name} onChange={event=>updateOperation(index,{name:event.target.value})}/></Field><Field label="操作标识"><Input name={'operation-id-'+index} value={operation.id} readOnly/></Field></div>
          <div className="moo-data-form-grid"><Field label="方法"><NativeSelect name={'operation-method-'+index} value={operation.method} onChange={event=>updateOperation(index,{method:event.target.value as 'GET'|'POST'})}><option value="GET">GET</option><option value="POST">POST</option></NativeSelect></Field><Field label="固定路径" hint="相对来源 origin，以 / 开头；不能包含查询串。"><Input name={'operation-path-'+index} value={operation.path} onChange={event=>updateOperation(index,{path:event.target.value})}/></Field></div>
          <div className="moo-data-form-grid"><Field label="幂等方式"><NativeSelect name={'operation-idempotency-'+index} value={operation.idempotency} onChange={event=>updateOperation(index,{idempotency:event.target.value as 'requestId'|'none'})}><option value="requestId">requestId（发送 Idempotency-Key）</option><option value="none">none（请求 id 仅用于本地核对）</option></NativeSelect></Field><Field label="响应上限（字节）" hint="1024–262144；默认 262144。"><Input name={'operation-max-bytes-'+index} type="number" min={1024} max={262144} value={operation.maxResponseBytes??''} onChange={event=>updateOperation(index,{maxResponseBytes:event.target.value===''?undefined:Number(event.target.value)})}/></Field></div>
          <Field label="操作说明"><Input name={'operation-description-'+index} maxLength={500} value={operation.description??''} onChange={event=>updateOperation(index,{description:event.target.value||undefined})}/></Field>
          <Field label="输入参数声明（JSON）" hint='扁平对象，例如 {"sku":{"type":"string","required":true}}；最多 20 个键。'><textarea name={'operation-input-'+index} rows={4} value={inputDrafts[operation.id]??'{}'} onChange={event=>setInputDrafts(current=>({...current,[operation.id]:event.target.value}))}/></Field>
          <Button type="button" size="sm" variant="ghost" onClick={()=>removeOperation(index)}>移除操作</Button>
        </fieldset>)}
      </section>
      <p className="moo-data-muted">每次运行最多 20 页、2000 条、60 秒。达到预算会明确失败，当前可用版本不会被替换。</p>
    </form>
  </Modal>;
}
