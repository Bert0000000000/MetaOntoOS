import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import type {OntologyKernelService} from '../../../contracts/ontology-kernel.ts';
import {loadStudioSession,loadStudioSessionOnce,StudioKernelError,StudioKernelStore} from './studio/demo-bridge.ts';
import {buildStudioDocument} from './studio/studio-document.ts';

const KERNEL_MESSAGES:Record<string,string>={
 INVALID_DEFINITION:'模型定义不符合内核约束',
 INVALID_PROPERTY:'属性定义不符合内核约束',
 INVALID_RELATION_PROPERTY:'关系属性定义不符合内核约束',
 INVALID_SECTIONS:'模型分区内容不符合内核约束',
 EMPTY_MODEL:'本体至少需要一个对象类型',
 EMPTY_ROLES:'关系类型缺少角色',
 UNKNOWN_OBJECT_TYPE:'关系角色引用了不存在的对象类型',
 UNKNOWN_PROPERTY:'引用了不存在的属性',
 DUPLICATE_DEFINITION:'模型内存在重复标识',
 CARDINALITY:'关系基数不合法',
 MODEL_IMMUTABLE:'已发布版本不可修改',
 MODEL_NOT_FOUND:'目标版本不存在',
 REVISION_CONFLICT:'草稿已被其他会话更新',
 OPERATION_CONFLICT:'操作冲突，请稍后重试',
 INVALID_STATE:'工作室状态格式不正确',
 UNKNOWN_ONTOLOGY:'未知的本体容器',
 INVALID_VERSION:'版本号不连续',
 OUTCOME_UNKNOWN:'内核未确认本次操作',
};
function describeError(error:unknown,prefix='操作失败'):string{
 if(error instanceof StudioKernelError){
  const friendly=KERNEL_MESSAGES[error.code];
  return friendly?`${prefix}：${friendly}（${error.code}）`:`${prefix}：${error.message}`;
 }
 return `${prefix}：${error instanceof Error?error.message:String(error)}`;
}

/**
 * Formal ontology studio: the v4 modeling workbench rendered in a sandboxed frame, with its storage
 * bridged to the authoritative kernel. Drafts, validation snapshots and publications are persisted;
 * instances, action execution and source bindings remain read-only reference surfaces.
 */
export function OntologyKernelStudio({service,identityKey,canWrite=true}:{
 service:OntologyKernelService;identityKey?:string;canWrite?:boolean;
}){
 const [store,setStore]=useState<StudioKernelStore|null>(null);
 const [bootRaw,setBootRaw]=useState<string|null>(null);
 const [epoch,setEpoch]=useState(0);
 const [frameReady,setFrameReady]=useState(false);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState<string|null>(null);
 const [notice,setNotice]=useState<string|null>(null);
 const [pending,setPending]=useState(0);
 const storeRef=useRef<StudioKernelStore|null>(null);
 const iframeRef=useRef<HTMLIFrameElement|null>(null);
 const queueRef=useRef<Promise<void>>(Promise.resolve());
 const generationRef=useRef(0);
 const failedRef=useRef(false);
 const reloadingRef=useRef(false);
 const noticeTimer=useRef<ReturnType<typeof setTimeout>|null>(null);

 const showNotice=useCallback((message:string)=>{
  setNotice(message);
  if(noticeTimer.current)clearTimeout(noticeTimer.current);
  noticeTimer.current=setTimeout(()=>{setNotice(null);},2800);
 },[]);
 useEffect(()=>()=>{if(noticeTimer.current)clearTimeout(noticeTimer.current);},[]);

 const installSession=useCallback((next:StudioKernelStore)=>{
  storeRef.current=next;
  setStore(next);
  setBootRaw(next.raw());
  setFrameReady(false);
  setEpoch(value=>value+1);
 },[]);

 const reloadFromKernel=useCallback(async(clearError:boolean,reason?:string)=>{
  const generation=++generationRef.current;
  reloadingRef.current=true;
  failedRef.current=false;
  setPending(0);
  setFrameReady(false);
  if(clearError)setError(null);
  try{
   // Let an in-flight save settle before reading, otherwise the reload could install a snapshot
   // older than the save that completes right after it.
   await queueRef.current.catch(()=>undefined);
   if(generation!==generationRef.current)return;
   const session=await loadStudioSession(service);
   if(generation!==generationRef.current)return;
   queueRef.current=Promise.resolve();
   reloadingRef.current=false;
   installSession(new StudioKernelStore(session));
   if(reason)showNotice(reason);
  }catch(err){
   if(generation!==generationRef.current)return;
   failedRef.current=true;
   reloadingRef.current=false;
   setError(describeError(err,'重新加载内核状态失败'));
  }
 },[service,installSession,showNotice]);

 useEffect(()=>{
  let cancelled=false;
  generationRef.current+=1;
  reloadingRef.current=true;
  failedRef.current=false;
  storeRef.current=null;
  setStore(null);setBootRaw(null);setPending(0);
  setLoading(true);setError(null);setNotice(null);setFrameReady(false);
  void (async()=>{
   try{
    await queueRef.current.catch(()=>undefined);
    if(cancelled)return;
    const session=await loadStudioSessionOnce(service,identityKey??'');
    if(cancelled)return;
    queueRef.current=Promise.resolve();
    reloadingRef.current=false;
    installSession(new StudioKernelStore(session));
    setLoading(false);
   }catch(err){
    if(cancelled)return;
    reloadingRef.current=false;
    setLoading(false);
    setError(describeError(err,'加载本体内核失败'));
   }
  })();
  return()=>{cancelled=true;};
 },[service,identityKey,installSession]);

 const enqueueSave=useCallback((raw:string)=>{
  const current=storeRef.current;
  if(!current||failedRef.current||reloadingRef.current||canWrite===false)return;
  const generation=generationRef.current;
  setPending(value=>value+1);
  queueRef.current=queueRef.current.then(async()=>{
   if(generation!==generationRef.current||failedRef.current||reloadingRef.current)return;
   try{
    const result=await current.accept(raw,service);
    if(generation!==generationRef.current)return;
    if(result.changed)showNotice(result.published?'已发布新版本并写入本体内核':'草稿已保存到本体内核');
   }catch(err){
    if(generation!==generationRef.current)return;
    failedRef.current=true;
    reloadingRef.current=true;
    const message=describeError(err,'保存到本体内核失败');
    setError(message);
    const recoveryGeneration=++generationRef.current;
    queueRef.current=Promise.resolve();
    setPending(0);
    try{
     const session=await loadStudioSession(service);
     if(recoveryGeneration!==generationRef.current)return;
     reloadingRef.current=false;
     installSession(new StudioKernelStore(session));
     failedRef.current=false;
    }catch(reloadErr){
     if(recoveryGeneration!==generationRef.current)return;
     reloadingRef.current=false;
     setError(`${message}；重新加载内核状态也失败：${describeError(reloadErr)}`);
    }
   }finally{
    if(generation===generationRef.current)setPending(value=>Math.max(0,value-1));
   }
  });
  },[service,installSession,showNotice,canWrite]);

 useEffect(()=>{
  const onMessage=(event:MessageEvent)=>{
   if(event.source!==iframeRef.current?.contentWindow)return;
   const data=event.data as {source?:string;type?:string;payload?:unknown;message?:unknown}|null;
   if(!data||data.source!=='metaonto-studio')return;
   if(data.type==='ready'){setFrameReady(true);return;}
   if(data.type==='error'){setError(`工作室脚本异常：${String(data.message??'未知错误')}`);return;}
   if(data.type==='reset'){void reloadFromKernel(true,'已从本体内核重新加载当前草稿与版本');return;}
   if(data.type==='save'&&typeof data.payload==='string')enqueueSave(data.payload);
  };
  window.addEventListener('message',onMessage);
  return()=>window.removeEventListener('message',onMessage);
 },[enqueueSave,reloadFromKernel]);

 const srcDoc=useMemo(()=>bootRaw===null?'':buildStudioDocument(bootRaw,canWrite===false),[bootRaw,canWrite]);
 const manualReload=()=>{void reloadFromKernel(true);};

 return <div className="oks-shell" data-oks="studio">
  {!store&&loading&&<div className="oks-overlay" role="status"><span className="oks-spinner" aria-hidden="true"/>正在连接本体内核…</div>}
  {!store&&!loading&&error&&<div className="oks-fatal" role="alert"><h2>本体工作室暂时无法加载</h2><p>{error}</p><button type="button" className="oks-action" onClick={manualReload}>重新加载</button></div>}
  {store&&!frameReady&&!error&&<div className="oks-overlay" role="status"><span className="oks-spinner" aria-hidden="true"/>正在加载本体工作室…</div>}
  {store&&error&&<div className="oks-error" role="alert"><span>{error}</span><button type="button" className="oks-action" onClick={manualReload}>重新加载</button></div>}
  {(pending>0||notice)&&!error&&<div className="oks-toast" role="status">{pending>0?'正在保存到本体内核…':notice}</div>}
  {store&&bootRaw!==null&&<iframe key={epoch} ref={iframeRef} name="metaontoos:ontology-studio" data-metaontoos-studio="true" className="oks-frame" title="MetaOntoOS 本体工作室" srcDoc={srcDoc} sandbox="allow-scripts allow-same-origin allow-downloads allow-modals allow-forms"/>}
 </div>;
}
