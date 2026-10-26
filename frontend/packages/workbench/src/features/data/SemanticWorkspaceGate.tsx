import React,{useEffect,useRef,useState} from 'react';
import type {SemanticDataService,SemanticStatus} from '../../contracts/semantic-data.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';

const errorText=(error:unknown)=>{const e=error as {message?:string;status?:number;code?:string};return [e?.message??'本体存储状态读取失败。',e?.status,e?.code].filter(Boolean).join(' · ');};

/** Mapping workspaces require a verified store; file and HTTP workflows remain independent. */
export function SemanticWorkspaceGate({service,identityKey,title,children,onOpenSources,onOpenFiles}:{service?:SemanticDataService;identityKey?:string;title:string;children:React.ReactNode;onOpenSources:()=>void;onOpenFiles:()=>void}){
 const {Button}=useWorkbenchUI();
 const identity=useRef({service,identityKey,abort:null as AbortController|null});
 if(identity.current.service!==service||identity.current.identityKey!==identityKey){identity.current.abort?.abort();identity.current={service,identityKey,abort:null};}
 const owner=identity.current;
 const [epoch,setEpoch]=useState(0),[snapshot,setSnapshot]=useState<{owner:typeof owner;epoch:number;status?:SemanticStatus;error?:string}|null>(null);
 const current=snapshot?.owner===owner&&snapshot.epoch===epoch?snapshot:null;
 useEffect(()=>{
  const abort=new AbortController(),signal=abort.signal;owner.abort=abort;
  void(async()=>{
   try{
    if(!service)throw Error('本体存储状态服务尚未接入，请联系管理员检查服务配置。');
    const status=await service.status(signal);
    if(signal.aborted||identity.current!==owner)return;
    if(status?.engine!=='neo4j'||!['ready','unconfigured','unavailable'].includes(status.state))throw Object.assign(Error('本体存储状态响应无效，请重新检查。'),{code:'INVALID_SEMANTIC_RESPONSE'});
    setSnapshot({owner,epoch,status});
   }catch(error){if(!signal.aborted&&identity.current===owner)setSnapshot({owner,epoch,error:errorText(error)});}
  })();
  return()=>abort.abort();
 },[owner,epoch]);
 const state=current?.status?.state;
 if(state==='ready')return <>{children}</>;
 return <section className="moo-semantic moo-data-workspace" data-testid="semantic-workspace-gate" data-metaontoos-scroll>
  <header className="moo-semantic-heading"><div><h1>{title}</h1><p>此工作区需要已就绪的本体权威存储。</p></div><Button size="sm" variant="outline" disabled={!current} onClick={()=>setEpoch(value=>value+1)}>重新检查</Button></header>
  <p className="moo-semantic-storage" role="status">Neo4j · 本体权威存储 · {state==='unconfigured'?'未配置':state==='unavailable'?'暂不可用':current?.error?'检查失败':'正在检查'}</p>
  {state==='unconfigured'&&<p>本体权威存储未配置，请联系管理员完成配置后重新检查。</p>}
  {state==='unavailable'&&<p>本体权威存储暂不可用，请稍后重新检查。</p>}
  {current?.error&&<p className="moo-semantic-error" role="alert">{current.error}</p>}
  <p>文件导入、HTTP 数据集与数据源管理可继续使用。</p>
  <Button size="sm" variant="outline" onClick={onOpenSources}>前往数据源</Button><Button size="sm" variant="ghost" onClick={onOpenFiles}>前往文件与接口</Button>
 </section>;
}
