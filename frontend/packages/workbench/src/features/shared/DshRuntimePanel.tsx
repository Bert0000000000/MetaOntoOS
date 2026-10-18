import React,{useEffect,useRef,useState} from 'react';
import type {DshFlags,DshRuntimeStatus,DshVersionStatus,DshUpdateResult,DshUpdateStatus,SharedService,Versioned} from '../../contracts/shared.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';

export interface DshRuntimeReadback {runtime:DshRuntimeStatus|null;loading:boolean;error:string}

export function useDshRuntime(service:SharedService,active:boolean,publishedVersion?:number):DshRuntimeReadback {
  const [readback,setReadback]=useState<DshRuntimeReadback>({runtime:null,loading:false,error:''});
  useEffect(()=>{
    if(!active)return;
    let stopped=false,timer:ReturnType<typeof setTimeout>|undefined,abort:AbortController|undefined;
    setReadback({runtime:null,loading:true,error:''});
    if(!service.dshRuntime){setReadback({runtime:null,loading:false,error:'当前宿主未提供运行状态，草稿仍保留。'});return;}
    const load=service.dshRuntime.bind(service);
    async function poll(){
      abort=new AbortController();
      try{const runtime=await load(abort.signal);if(!stopped)setReadback({runtime,loading:false,error:''});}
      catch(error){if(!stopped&&!abort.signal.aborted)setReadback({runtime:null,loading:false,error:error instanceof Error?error.message:'运行状态读取失败，草稿仍保留。'});}
      finally{if(!stopped)timer=setTimeout(()=>void poll(),5000);}
    }
    void poll();
    return ()=>{stopped=true;if(timer!==undefined)clearTimeout(timer);abort?.abort();};
  },[service,active,publishedVersion]);
  return readback;
}

export interface DshVersionReadback {
  version:DshVersionStatus|null;
  loading:boolean;
  error:string;
  checking:boolean;
  saving:boolean;
  updating:boolean;
  updateStatus:DshUpdateStatus|null;
  updateLoading:boolean;
  updateError:string;
  check:(refresh?:boolean)=>Promise<void>;
  setAutoCheck:(enabled:boolean)=>Promise<void>;
  applyUpdate:(version:string)=>Promise<DshUpdateResult|null>;
}

export function useDshVersion(service:SharedService,active:boolean):DshVersionReadback {
  const [state,setState]=useState<Omit<DshVersionReadback,'check'|'setAutoCheck'|'applyUpdate'>>({version:null,loading:false,error:'',checking:false,saving:false,updating:false,updateStatus:null,updateLoading:false,updateError:''});
  const alive=useRef(true),generation=useRef(0),busy=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++;};},[]);
  useEffect(()=>{
    if(!active)return;
    if(!service.dshVersion){setState({version:null,loading:false,error:'当前宿主未提供 dsh 版本信息。',checking:false,saving:false,updating:false,updateStatus:null,updateLoading:false,updateError:''});return;}
    const current=++generation.current,abort=new AbortController();
    setState(value=>({...value,loading:true,error:''}));
    service.dshVersion(abort.signal).then(version=>{if(abort.signal.aborted||!alive.current||generation.current!==current)return;setState(value=>({...value,version,loading:false,error:''}));}).catch(error=>{if(abort.signal.aborted||!alive.current||generation.current!==current)return;setState(value=>({...value,loading:false,error:error instanceof Error?error.message:'dsh 版本信息读取失败。'}));});
    return()=>{abort.abort();};
  },[service,active]);
  useEffect(()=>{
    if(!active||!service.dshVersion)return;
    const timer=setInterval(()=>{
      if(busy.current||document.visibilityState==='hidden')return;
      void service.dshVersion?.().then(version=>{if(alive.current)setState(value=>({...value,version}));}).catch(()=>{});
    },15000);
    return()=>clearInterval(timer);
  },[service,active]);
  useEffect(()=>{
    if(!active||!state.version?.updateAvailable||!state.version.recommended){setState(value=>({...value,updateStatus:null,updateLoading:false,updateError:''}));return;}
    if(!service.dshUpdateStatus){setState(value=>({...value,updateStatus:null,updateLoading:false,updateError:'当前宿主不支持运行时更新。'}));return;}
    let stopped=false;
    setState(value=>({...value,updateLoading:true,updateError:''}));
    service.dshUpdateStatus(state.version.recommended.version).then(updateStatus=>{if(!stopped&&alive.current)setState(value=>({...value,updateStatus,updateLoading:false}));}).catch(error=>{if(!stopped&&alive.current)setState(value=>({...value,updateLoading:false,updateError:error instanceof Error?error.message:'更新镜像状态读取失败。'}));});
    return()=>{stopped=true;};
  },[service,active,state.version?.updateAvailable,state.version?.recommended?.version,state.version?.checkedAt,state.version?.updatedAt]);
  async function check(refresh=true) {
    if(busy.current)return;
    if(!service.dshVersion){setState(value=>({...value,error:'当前宿主未提供 dsh 版本检查。'}));return;}
    busy.current=true;setState(value=>({...value,checking:true,error:''}));
    try{const version=refresh&&service.checkDshVersion?await service.checkDshVersion():await service.dshVersion();if(alive.current)setState(value=>({...value,version,checking:false,error:''}));}
    catch(error){if(alive.current)setState(value=>({...value,checking:false,error:error instanceof Error?error.message:'官方版本检查失败，请稍后重试。'}));}
    finally{busy.current=false;}
  }
  async function setAutoCheck(enabled:boolean) {
    if(busy.current)return;
    if(!service.setDshAutoCheck){setState(value=>({...value,error:'当前宿主不支持自动检查设置。'}));return;}
    busy.current=true;setState(value=>({...value,saving:true,error:''}));
    try{const version=await service.setDshAutoCheck({autoCheck:enabled});if(alive.current)setState(value=>({...value,version,saving:false,error:''}));}
    catch(error){if(alive.current)setState(value=>({...value,saving:false,error:error instanceof Error?error.message:'自动检查设置保存失败，请重试。'}));}
    finally{busy.current=false;}
  }
  async function applyUpdate(version:string):Promise<DshUpdateResult|null> {
    if(busy.current)return null;
    if(!service.applyDshUpdate){setState(value=>({...value,updateError:'当前宿主不支持运行时更新。'}));return null;}
    busy.current=true;setState(value=>({...value,updating:true,updateError:''}));
    try{return await service.applyDshUpdate(version);}
    catch(error){if(alive.current)setState(value=>({...value,updateError:error instanceof Error?error.message:'运行时更新失败，请重试。'}));return null;}
    finally{busy.current=false;if(alive.current)setState(value=>({...value,updating:false}));}
  }
  return {...state,check,setAutoCheck,applyUpdate};
}

export function DshVersionPanel({readback,canManage}:{readback:DshVersionReadback;canManage:boolean}){
  const {Button,Modal}=useWorkbenchUI();
  const {version,loading,error,checking,saving,updating,updateStatus,updateLoading,updateError}=readback;
  const [confirming,setConfirming]=useState(false);
  const target=version?.recommended?.version;
  const canApply=Boolean(canManage&&updateStatus?.available&&target&&!updating);
  const label=!version?'待读取':loading||checking||version.status==='checking'?'正在检查':error||version.status==='error'?'检查失败':version.status==='update-available'?'有新版本':version.status==='current'?'已是最新':'待检查';
  const time=(value:string|null|undefined)=>value?new Date(value).toLocaleString('zh-CN'):'尚未检查';
  const interval=version?Math.max(1,Math.round(version.autoCheck.intervalMinutes/60)):6;
  return <><section className="moo-shared-panel" data-testid="dsh-version-panel" aria-label="dsh 版本与更新">
    <div className="moo-shared-panel-head"><h2>版本与更新</h2><span role="status">{label}</span></div>
    <div className="moo-shared-content">
      {loading&&!version?<p role="status">正在读取 dsh 版本…</p>:version?<>
        <dl className="moo-shared-runtime-versions moo-shared-version-grid">
          <div><dt>当前运行版本</dt><dd>{version.current.startsWith('无法')?version.current:'v'+version.current}</dd><small>来自已安装的官方包</small></div>
          <div><dt>官方同渠道版本</dt><dd>{version.recommended?version.recommended.version:'待检查'}</dd><small>{version.recommended?version.recommended.tag+' 通道':'读取官方 npm 注册表'}</small></div>
          <div><dt>最近检查</dt><dd>{time(version.checkedAt)}</dd><small>{version.autoCheck.enabled?`自动检查每 ${interval} 小时${version.autoCheck.nextCheckAt?' · 下次 '+time(version.autoCheck.nextCheckAt):''}`:'仅手动检查'}</small></div>
        </dl>
        {version.official.length>0&&<ul className="moo-shared-version-channels" aria-label="官方发布通道">{version.official.map(channel=><li key={channel.tag}><span>{channel.tag}</span>{channel.version}</li>)}</ul>}
        <p className={version.updateAvailable?'moo-shared-version-update':'moo-shared-note'} role="status">{version.message}</p>
        {error&&<p role="alert" className="moo-shared-error">{error}</p>}
        {!error&&version.error&&<p role="alert" className="moo-shared-error">{version.error}</p>}
        {version.persistence==='failed'&&<p role="alert" className="moo-shared-error">版本信息未能保存到共享配置服务，将在下次检查重试。</p>}
        {version.persistence==='saved'&&<p className="moo-shared-note">已保存到共享配置服务{version.updatedAt?' · '+time(version.updatedAt):''}。</p>}
        {version.persistence==='unavailable'&&<p className="moo-shared-note">当前宿主未连接共享配置存储，本次结果仅在内存中。</p>}
        {version.persistence==='pending'&&<p className="moo-shared-note">等待保存到共享配置服务。</p>}
        <div className="moo-shared-version-actions">
          <Button size="sm" disabled={checking||loading} onClick={()=>void readback.check(true)}>{checking?'正在检查…':'检查官方版本'}</Button>
          {version.updateAvailable&&version.recommended&&<Button size="sm" variant="primary" disabled={!canApply} onClick={()=>setConfirming(true)}>{updating?'正在更新…':updateLoading?'正在核对更新镜像…':updateStatus?.available?`更新到 v${version.recommended.version}`:'更新镜像未就绪'}</Button>}
          <button type="button" role="switch" aria-label="自动检查 dsh 官方版本" aria-checked={version.autoCheck.enabled} disabled={!canManage||saving} className="moo-shared-switch" onClick={()=>void readback.setAutoCheck(!version.autoCheck.enabled)}><span/>{saving?'正在保存…':version.autoCheck.enabled?'自动检查已开启':'开启自动检查任务'}</button>
        </div>
        {version.updateAvailable&&updateStatus&&!updateStatus.available&&<p className="moo-shared-note">{updateStatus.message}</p>}
        {updateError&&<p role="alert" className="moo-shared-error">{updateError}</p>}
        <p className="moo-shared-note">检查结果和自动检查设置保存到共享配置服务；更新按钮只应用平台已构建的运行时镜像，重建当前个人容器并保留数据卷。自动检查只读取 npm 官方注册表并提示新版本，不会自行升级。</p>
      </>:<div><p role="alert" className="moo-shared-error">{error||'dsh 版本信息不可用。'}</p><Button size="sm" disabled={checking} onClick={()=>void readback.check(true)}>{checking?'正在检查…':'重新检查'}</Button></div>}
    </div>
  </section>
  {confirming&&version?.recommended&&<Modal open title="更新个人运行时？" closeLabel="取消更新" onClose={()=>{if(!updating)setConfirming(false);}} className="moo-shared-modal" contentClassName="moo-shared-modal-content" footer={<><Button disabled={updating} onClick={()=>setConfirming(false)}>取消</Button><Button variant="primary" disabled={updating} onClick={()=>{void readback.applyUpdate(version.recommended!.version).then(result=>{if(result)window.location.reload();});}}>{updating?'正在更新…':'确认更新'}</Button></>}>
    <p>将切换到 <strong>{updateStatus?.target?.tag??`运行时 ${version.recommended.version}`}</strong>。更新会重建当前个人运行时并中断正在运行的会话，`home`/`work` 数据卷保留；新镜像启动失败时会尝试回滚到当前镜像。</p>
    <p className="moo-shared-note">当前版本 {version.current}，目标版本 {version.recommended.version}。更新完成后页面会自动重新加载。</p>
    {updateError&&<p role="alert" className="moo-shared-error">{updateError}</p>}
  </Modal>}
  </>;
}

export function DshRuntimePanel({dsh,readback}:{dsh:Versioned<DshFlags>;readback:DshRuntimeReadback}){
  const {runtime,loading,error}=readback,pending=JSON.stringify(dsh.draft)!==JSON.stringify(dsh.effective);
  const state=error?'读取失败':loading?'正在读取':!runtime?'尚未连接':runtime.status==='applied'?(runtime.appliedVersion===dsh.version?'已应用':'等待应用最新发布'):({'not-connected':'尚未连接',applying:'正在应用',error:'应用失败'} as const)[runtime.status];
  const verified=runtime?.status==='applied'&&!error;
  const version=(value:number|null|undefined)=>value===null||value===undefined?'尚无版本':'v'+value;
  return <section className="moo-shared-panel" data-testid="dsh-runtime-panel" aria-label="dsh 实例应用状态">
    <div className="moo-shared-panel-head"><h2>实例应用状态</h2><span role="status">{state}</span></div>
    <div className="moo-shared-content">
      <dl className="moo-shared-runtime-versions"><div><dt>已保存草稿</dt><dd>{pending?'草稿尚未发布':'与已发布一致'}</dd></div><div><dt>已发布版本</dt><dd>{version(dsh.effective?dsh.version:null)}</dd></div><div><dt>实例应用版本</dt><dd>{verified?version(runtime.appliedVersion):'待核验'}{!verified&&runtime?.appliedVersion!==null&&runtime?.appliedVersion!==undefined&&<small>上次读回 {version(runtime.appliedVersion)}</small>}</dd></div></dl>
      {error?<p role="alert" className="moo-shared-error">{error} 当前实例值待核验；草稿仍保留。</p>:runtime&&<p role={runtime.status==='error'?'alert':undefined} className={runtime.status==='error'?'moo-shared-error':'moo-shared-note'}>{runtime.message}</p>}
      {runtime?.publishedVersion!==null&&runtime?.publishedVersion!==undefined&&runtime.publishedVersion!==dsh.version&&<p className="moo-shared-note">宿主已读取发布版本 {version(runtime.publishedVersion)}，等待与当前发布版本 v{dsh.version} 对齐。</p>}
      <p className="moo-shared-note">规划、协作与工具策略用于新会话和恢复会话；运行中的会话与任务保留原配置。日志开关用于后续模型请求。</p>
      <p className="moo-shared-note">实例应用值表示允许或禁用；预设范围由实例读回。MCP 允许接入不代表已配置服务器。</p>
      {runtime?.checkedAt&&<p className="moo-shared-note">最近检查：{new Date(runtime.checkedAt).toLocaleString('zh-CN')}{verified&&runtime.appliedAt&&<> · 应用时间：{new Date(runtime.appliedAt).toLocaleString('zh-CN')}</>}</p>}
      <span className="moo-shared-note">打开此标签时每 5 秒刷新运行状态。</span>
    </div>
  </section>;
}
