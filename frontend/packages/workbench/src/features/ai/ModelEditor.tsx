import React,{useEffect,useRef,useState} from 'react';
import {Field,useWorkbenchUI} from '../../ui/WorkbenchUI';
import type {AiCreateInput,AiSaveInput,AiResource,AiModelResource,AiService,AiCredentialOption,ModelConfig} from '../../contracts/ai.ts';
import {AiServiceError} from '../../services/http-ai-service.ts';
import {newModelEdit,modelEditFromResource,modelEditInput,type ModelEdit} from './model-editor-model.ts';
import {methodEditStore,type RetainedMethodEdit} from './edit-session.ts';

export function ModelEditor({resource,service,retained,onSaved,onClose,onDirty,onEdit}:{resource:AiModelResource|null;service:AiService;retained?:RetainedMethodEdit|null;onSaved:(value:AiResource)=>void;onClose:()=>void;onDirty:(dirty:boolean)=>void;onEdit:(edit:ModelEdit,dirty:boolean,committed:AiResource|null,conflicted:boolean)=>void}){
 const {Button,Input}=useWorkbenchUI(),[initial]=useState(()=>resource?modelEditFromResource(resource):newModelEdit()),[edit,setEdit]=useState<ModelEdit>(()=>retained?.edit as ModelEdit??initial),[error,setError]=useState(retained?.error??''),[busy,setBusy]=useState(Boolean(retained?.pending||retained?.committed)),[latest,setLatest]=useState<AiModelResource|null>(null),[committed,setCommitted]=useState<AiResource|null>(retained?.committed??null),[conflicted,setConflicted]=useState(retained?.conflicted??false),[credentials,setCredentials]=useState<AiCredentialOption[]|null>(null),[credentialError,setCredentialError]=useState('');
 const active=useRef(true),first=useRef<HTMLDivElement>(null),dirty=JSON.stringify(edit)!==JSON.stringify(initial);
 useEffect(()=>{active.current=true;first.current?.querySelector('input')?.focus();return()=>{active.current=false;};},[]);
 useEffect(()=>{const abort=new AbortController();void loadCredentials(abort.signal);return()=>abort.abort();},[service]);
 useEffect(()=>{onDirty(dirty);return()=>onDirty(false);},[dirty,onDirty]);
 useEffect(()=>{onEdit(edit,dirty,committed,conflicted);},[edit,dirty,committed,conflicted,onEdit]);
 useEffect(()=>{const session=methodEditStore.get(service);if(session?.pending||session?.committed)void submit();},[]);
 useEffect(()=>{if(!dirty)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[dirty]);
 async function loadCredentials(signal?:AbortSignal){setCredentialError('');try{const value=await service.modelCredentials(signal);if(active.current&&!signal?.aborted)setCredentials(value.credentials);}catch(e){if(active.current&&!signal?.aborted)setCredentialError(e instanceof Error?e.message:'凭据选项读取失败。');}}
 const set=<K extends keyof ModelEdit>(key:K,value:ModelEdit[K])=>setEdit(old=>({...old,[key]:value}));
 async function submit(){setError('');setBusy(true);try{
  methodEditStore.set(service,{resource,kind:'model',edit,committed,conflicted});
  const saved=await methodEditStore.write(service,()=>{const input=modelEditInput(edit);return resource?service.save(resource.id,input as AiSaveInput):service.create(input as AiCreateInput);});
  if(!active.current)return;setCommitted(saved);const readback=await service.get(saved.id);if(readback.kind!=='model')throw Error('模型读取类型不匹配。');if(active.current)onSaved(readback);
 }catch(e){if(active.current){setError(e instanceof Error?e.message:'保存失败，输入仍保留。');setConflicted(e instanceof AiServiceError&&e.status===409);}}finally{if(active.current)setBusy(false);}}
 async function compare(){setBusy(true);try{const value=await service.get(resource!.id);if(value.kind!=='model')throw Error('模型读取类型不匹配。');if(active.current)setLatest(value);}catch(e){if(active.current)setError(e instanceof Error?e.message:'读取失败。');}finally{if(active.current)setBusy(false);}}
 return <div ref={first} className="moo-ai-editor" data-testid="ai-model-editor"><h2>{resource?'编辑模型草稿':'新建模型'}</h2><p>保存仅更新草稿。登记与发布只建立配置引用；可用性检查、实际调用与 dsh 消费尚未开放。</p><form onSubmit={e=>{e.preventDefault();void submit();}}><fieldset disabled={busy||Boolean(committed)} className="moo-ai-fields">
 <Field label="模型标识" hint="平台资源标识，创建后不可修改；与提供方模型 ID 分开"><Input required maxLength={80} readOnly={Boolean(resource)} value={edit.key} onChange={e=>set('key',e.target.value)}/></Field>
 <Field label="模型名称"><Input required maxLength={100} value={edit.name} onChange={e=>set('name',e.target.value)}/></Field>
 <Field label="描述"><textarea rows={3} maxLength={4000} value={edit.description} onChange={e=>set('description',e.target.value)}/></Field>
 <Field label="接入方式" hint="内部推理接入仍需有效凭据引用和当前授权"><select value={edit.mode} onChange={e=>set('mode',e.target.value as ModelConfig['mode'])}><option value="external">外部 API</option><option value="internal">企业内部推理</option></select></Field>
 <Field label="协议" hint="协议描述未来请求格式；当前仅登记，未执行请求"><select value={edit.protocol} onChange={e=>set('protocol',e.target.value as ModelConfig['protocol'])}><option value="openai-completions">OpenAI 兼容 Chat Completions</option><option value="openai-responses">OpenAI Responses</option></select></Field>
 <Field label="提供方模型 ID" hint="由提供方定义，例如 deepseek-flash"><Input required maxLength={200} value={edit.modelId} onChange={e=>set('modelId',e.target.value)}/></Field>
 <Field label="服务 API 基址" hint={`填写 API 基址，可含 /v1 前缀。未来按协议追加 ${edit.protocol==='openai-completions'?'chat/completions':'responses'}；不填写密钥、查询参数或片段。`}><Input required type="url" maxLength={2048} value={edit.endpoint} onChange={e=>set('endpoint',e.target.value)}/></Field>
 <Field label="共享凭据引用" hint="只展示当前身份和 AI 资源可使用的有效引用。密钥通过共享配置维护。"><select required value={edit.credentialRef} onChange={e=>set('credentialRef',e.target.value)}><option value="">{credentials===null?'正在读取凭据选项…':'请选择有效凭据引用'}</option>{edit.credentialRef&&!credentials?.some(c=>c.id===edit.credentialRef)&&<option value={edit.credentialRef} disabled>原引用当前不可用，请重新选择</option>}{credentials?.map(c=><option key={c.id} value={c.id}>{c.name} · v{c.version}</option>)}</select></Field>
 {credentials?.length===0&&<p role="status">尚无可用共享凭据引用。请由共享配置管理员配置当前身份与 AI 资源的使用范围，再刷新选项。</p>}{credentialError&&<p role="alert">{credentialError}</p>}<Button type="button" onClick={()=>void loadCredentials()}>刷新凭据选项</Button>
 <fieldset><legend>能力声明</legend><p>声明的预期能力，尚未通过实际调用检查。</p>{([['text','文本'],['structured','结构化输出'],['tools','工具调用'],['vision','视觉']] as const).map(([capability,label])=><label className="moo-ai-capability" key={capability}><input type="checkbox" checked={edit.capabilities.includes(capability)} disabled={capability==='text'} onChange={e=>set('capabilities',e.target.checked?[...edit.capabilities,capability]:edit.capabilities.filter(c=>c!==capability))}/>{label}{capability==='text'?'（必选）':''}</label>)}</fieldset></fieldset>
 {error&&<p role="alert" className="moo-ai-error">{error}</p>}{committed&&<p role="status">已提交草稿，正在核对服务端读回。读取失败时可重试，当前输入保留。</p>}
 {conflicted&&resource&&<div className="moo-ai-conflict"><p>当前输入仍保留。先读取最新内容进行比较，再决定是否使用当前输入保存。</p><Button type="button" disabled={busy} onClick={()=>void compare()}>读取最新模型用于比较</Button>{latest&&<><pre>{JSON.stringify({name:latest.name,...latest.draft},null,2)}</pre><Button type="button" disabled={busy} onClick={()=>{set('revision',latest.revision);setLatest(null);setConflicted(false);setError('已采用最新修订号，当前输入仍保留，请核对后保存。');}}>保留输入并采用最新修订号</Button></>}</div>}
 <div className="moo-ai-actions"><Button type="button" disabled={busy} onClick={onClose}>取消编辑</Button><Button type="submit" variant="primary" disabled={busy||!committed&&(!credentials?.some(c=>c.id===edit.credentialRef))}>{busy?'正在保存并读回…':committed?'重试读取已保存草稿':'保存草稿'}</Button></div></form></div>;
}
