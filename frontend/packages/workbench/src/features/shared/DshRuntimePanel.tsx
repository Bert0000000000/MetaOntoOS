import React,{useEffect,useState} from 'react';
import type {DshFlags,DshRuntimeStatus,SharedService,Versioned} from '../../contracts/shared.ts';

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
