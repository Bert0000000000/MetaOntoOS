import React,{useEffect,useId,useRef,useState} from 'react';
import type {DataConnectorCapability,DataPostgresConfig,DataPostgresSource,DataPostgresSourceInput,DataPostgresSourceList,DataIntegrationService} from '../../contracts/data-integration.ts';
import {Field,useWorkbenchUI} from '../../ui/WorkbenchUI';
import {NativeSelect} from '../../ui/NativeSelect';
import {integrationError} from './DataIntegrationViews';
import {DataConnectorCapabilities} from './DataConnectorCapabilities';

const initial:DataPostgresSourceInput={name:'',description:'',status:'active',connector:{type:'postgresql',version:1},config:{host:'',port:5432,database:'',schema:'public',user:'',auth:{kind:'password',credentialRef:''},tls:{mode:'require'}}};
const loopback=(host:string)=>/^(localhost|127\.0\.0\.1|::1)$/i.test(host);

function validate(draft:DataPostgresSourceInput):string {
  const {name,description,config}=draft;
  if(!name.trim()||name.trim().length>120||description.length>2000)return '请填写 120 字以内的来源名称，说明最多 2000 字。';
  if(!config.host.trim()||config.host.length>253||/[\u0000-\u001f\u007f]/.test(config.host))return '数据库主机必须是有效的主机名或 IP 地址。';
  if(!Number.isSafeInteger(config.port)||config.port<1||config.port>65535)return '数据库端口须为一至六五五三五。';
  for(const [value,label] of [[config.database,'数据库'],[config.schema,'模式'],[config.user,'用户']] as const){
    if(!value.trim()||value.length>63||/[\u0000-\u001f\u007f]/.test(value))return `${label}名称无效。`;
  }
  if(/^pg_/i.test(config.schema)||config.schema.toLowerCase()==='information_schema')return '系统模式不能作为数据读取范围。';
  if(!config.auth.credentialRef)return '请选择共享配置中的数据库凭据。';
  if(config.tls.mode==='disable'&&!loopback(config.host.trim()))return '非本机数据库必须启用 TLS。';
  return '';
}

export function DataPostgresSourceEditor({service,source,options,onSaved,onClose}:{service:DataIntegrationService;source?:DataPostgresSource;options:DataPostgresSourceList;onSaved:(source:DataPostgresSource)=>void;onClose:()=>void}) {
  const {Button,Input,Modal}=useWorkbenchUI(),formId=useId();
  const [draft,setDraft]=useState<DataPostgresSourceInput>(()=>source?{name:source.name,description:source.description,status:source.status,connector:source.connector,config:source.config}:initial);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[capability,setCapability]=useState<DataConnectorCapability|null>(null);
  const [conflict,setConflict]=useState(false),[latest,setLatest]=useState<DataPostgresSource|null>(null);
  const request=useRef<AbortController|null>(null),association=useRef<{signature:string;id:string}|null>(null);
  useEffect(()=>()=>request.current?.abort(),[service,source?.id]);
  const change=<K extends keyof DataPostgresSourceInput>(key:K,value:DataPostgresSourceInput[K])=>setDraft(v=>({...v,[key]:value}));
  const configure=<K extends keyof DataPostgresConfig>(key:K,value:DataPostgresConfig[K])=>setDraft(v=>({...v,config:{...v.config,[key]:value}}));
  const targetApproved=options.allowedTargets.some(target=>target.host===draft.config.host.trim()&&target.port===draft.config.port);
  function canonical():DataPostgresSourceInput {return {...draft,name:draft.name.trim(),config:{...draft.config,host:draft.config.host.trim(),database:draft.config.database.trim(),schema:draft.config.schema.trim(),user:draft.config.user.trim()}};}
  async function verify() {
    if(busy||!options.canManage)return;
    const invalid=validate(draft);if(invalid){setError(invalid);return;}
    if(typeof service.specPostgresConfig!=='function'){setError('当前工作台未接入数据库连接器。');return;}
    request.current?.abort();const abort=new AbortController();request.current=abort;setBusy(true);setError('');setNotice('');setCapability(null);
    try{const value=await service.specPostgresConfig({config:canonical().config},abort.signal);if(!abort.signal.aborted){setCapability(value.capabilities);setNotice('配置校验通过；未连接数据库。保存后请执行连接检查。');}}
    catch(reason){if(!abort.signal.aborted)setError(integrationError(reason));}
    finally{if(!abort.signal.aborted)setBusy(false);}
  }
  async function save() {
    if(busy||!options.canManage||conflict&&!latest)return;
    const invalid=validate(draft);if(invalid){setError(invalid);return;}
    if(source?typeof service.savePostgresSource!=='function':typeof service.createPostgresSource!=='function'){setError('当前工作台未接入数据库连接器。');return;}
    const input=canonical();request.current?.abort();const abort=new AbortController();request.current=abort;setBusy(true);setError('');setNotice('');
    try{let result:DataPostgresSource;if(source)result=await service.savePostgresSource!(source.id,{...input,revision:latest?.revision??source.revision},abort.signal);else{const signature=JSON.stringify(input);if(association.current?.signature!==signature)association.current={signature,id:crypto.randomUUID()};result=await service.createPostgresSource!({...input,requestId:association.current.id},abort.signal);}if(!abort.signal.aborted)onSaved(result);}
    catch(reason){if(abort.signal.aborted)return;const failure=reason as {status?:number};if(failure.status===409){setConflict(true);setLatest(null);setError('来源配置已变化，输入已保留。请先核对最新来源，再明确保存。');}else setError(integrationError(reason));}
    finally{if(!abort.signal.aborted)setBusy(false);}
  }
  async function readLatest() {
    if(busy||!source||typeof service.postgresSources!=='function')return;
    request.current?.abort();const abort=new AbortController();request.current=abort;setBusy(true);setError('');
    try{const result=await service.postgresSources(abort.signal);if(abort.signal.aborted)return;const found=result.items.find(item=>item.id===source.id)??null;setLatest(found);setError(found?'最新来源已读取，当前输入保留。请核对后明确再次保存。':'该来源已不可见，当前输入仍保留。');}
    catch(reason){if(!abort.signal.aborted)setError(integrationError(reason));}
    finally{if(!abort.signal.aborted)setBusy(false);}
  }
  const close=()=>{request.current?.abort();onClose();};
  return <Modal open title={source?'编辑 PostgreSQL 来源':'新建 PostgreSQL 来源'} closeLabel="关闭数据库来源配置" description="登记只读数据库连接；密码只引用共享配置中的凭据，不在此填写。" className="moo-data-modal moo-data-integration-modal" contentClassName="moo-data-modal-content" onClose={close} footer={<div className="moo-data-editor-actions"><Button onClick={close}>取消</Button><Button variant="outline" disabled={busy||!options.canManage} onClick={()=>void verify()}>{busy?'正在处理…':'校验配置'}</Button>{conflict&&<Button disabled={busy} onClick={()=>void readLatest()}>核对最新来源</Button>}<Button type="submit" form={formId} variant="primary" disabled={busy||!options.canManage||conflict&&!latest}>{busy?'正在保存…':conflict&&latest?'按最新修订再次保存':'保存来源'}</Button></div>}>
    <form id={formId} className="moo-data-editor" onSubmit={event=>{event.preventDefault();void save();}}>
      {!options.canManage&&<p role="alert" className="moo-data-error">当前账号可以查看数据库连接；新增和编辑需要完整数据读写权限。</p>}
      {error&&<p role="alert" className="moo-data-error">{error}</p>}{notice&&<p role="status" className="moo-data-notice">{notice}</p>}
      {latest&&<div className="moo-data-latest"><strong>最新来源：{latest.name}</strong><p>修订 {latest.revision} · {latest.config.host}:{latest.config.port}/{latest.config.database}</p><p>{latest.description}</p></div>}
      <Field label="来源名称"><Input name="pg-source-name" required maxLength={120} disabled={!options.canManage} value={draft.name} onChange={event=>change('name',event.target.value)}/></Field>
      <Field label="来源说明"><textarea name="pg-source-description" rows={2} maxLength={2000} disabled={!options.canManage} value={draft.description} onChange={event=>change('description',event.target.value)}/></Field>
      <div className="moo-data-form-grid"><Field label="状态"><NativeSelect name="pg-source-status" disabled={!options.canManage} value={draft.status} onChange={event=>change('status',event.target.value as 'active'|'disabled')}><option value="active">启用</option><option value="disabled">停用</option></NativeSelect></Field><Field label="TLS 模式" hint="仅本机连接可使用“关闭”。"><NativeSelect name="pg-source-tls" disabled={!options.canManage} value={draft.config.tls.mode} onChange={event=>configure('tls',{mode:event.target.value as 'disable'|'require'|'verify-full'})}><option value="disable">关闭（仅本机）</option><option value="require">要求 TLS</option><option value="verify-full">校验证书</option></NativeSelect></Field></div>
      <div className="moo-data-form-grid"><Field label="主机"><Input name="pg-source-host" required maxLength={253} disabled={!options.canManage} value={draft.config.host} onChange={event=>configure('host',event.target.value)}/></Field><Field label="端口"><Input name="pg-source-port" type="number" min={1} max={65535} required disabled={!options.canManage} value={String(draft.config.port)} onChange={event=>configure('port',Number(event.target.value))}/></Field></div>
      {!targetApproved&&draft.config.host.trim()&&<p className="moo-data-scope">该目标尚未在数据网络策略中批准。可以保存配置；连接检查与读取仍会被拒绝。</p>}
      <div className="moo-data-form-grid"><Field label="数据库"><Input name="pg-source-database" required maxLength={63} disabled={!options.canManage} value={draft.config.database} onChange={event=>configure('database',event.target.value)}/></Field><Field label="模式"><Input name="pg-source-schema" required maxLength={63} disabled={!options.canManage} value={draft.config.schema} onChange={event=>configure('schema',event.target.value)}/></Field></div>
      <Field label="数据库用户"><Input name="pg-source-user" required maxLength={63} disabled={!options.canManage} value={draft.config.user} onChange={event=>configure('user',event.target.value)}/></Field>
      <Field label="共享数据库凭据" hint="凭据值由服务端读取；这里只选择引用。"><NativeSelect name="pg-source-credential" required disabled={!options.canManage} value={draft.config.auth.credentialRef} onChange={event=>configure('auth',{kind:'password',credentialRef:event.target.value})}><option value="">选择共享凭据</option>{options.credentials.map(credential=><option key={credential.id} value={credential.id}>{credential.name} · 版本 {credential.version}</option>)}</NativeSelect></Field>
      {capability&&<DataConnectorCapabilities capability={capability} title="本次声明的数据库能力"/>}
      <p className="moo-data-muted">保存只登记配置；连接检查会验证只读会话、模式权限与可读表，并发现表、列与主键。保存后需重新检查来源。</p>
    </form>
  </Modal>;
}
