(() => {
  'use strict';
  const query=new URLSearchParams(location.search),enabled=query.has('embed');
  const ontologyPages=['objects','graph','semantics','actions','bindings','versions'];
  const appRoutes=Object.freeze({'APP-01':'overview','APP-02':'forms','APP-03':'records','APP-04':'analysis','APP-05':'flows','APP-06':'actions','APP-07':'tasks','APP-08':'releases','APP-09':'collaboration'});
  const route={center:'ONTO',page:'objects',objectId:null,error:''};
  const nameParts=String(window.name||'').split(':');
  const namedOwner=nameParts.length===3&&nameParts[0]==='metaontoos'&&nameParts.slice(1).every(part=>part.length>0&&part.length<=480&&!/[\u0000-\u001f\u007f]/.test(part))?window.name:null;
  const frameId=window.frameElement?.id;
  const bufferOwner=namedOwner||(frameId&&/^[A-Za-z0-9_-]{1,160}$/.test(frameId)?'frame:'+frameId:'standalone');
  if(enabled){
    document.documentElement.classList.add('dsh-embed');
    const notice=document.createElement('div');notice.id='embed-notice';notice.className='embed-notice';
    const label=document.createElement('strong');label.textContent='原型 · 示例数据';
    const note=document.createElement('span');note.textContent='所有编辑、查询、授权与发布均为本地模拟';notice.append(label,note);document.body.prepend(notice);
    if(['embed','center','page','objectId'].some(key=>query.getAll(key).length>1))route.error='同一路由参数不能重复。请从工作台入口重新选择页面。';
    else if(query.get('embed')!=='dsh')route.error='不支持此嵌入方式。请使用 dsh 工作台入口。';
    else {
      const centerId=query.get('center')||'ONTO',center=['ONTO','DATA','AI','APP','SHARED'].includes(centerId)?window.ModuleCatalog.find(c=>c.id===centerId):null;
      if(!center)route.error='未知中心。请从工作台入口选择已登记的中心。';
      else {
        const page=query.get('page')||(centerId==='ONTO'?'objects':center.modules[0]?.id);
        if(centerId==='ONTO'?!ontologyPages.includes(page):!center.modules.some(module=>module.id===page))route.error='未知页面，或页面不属于当前中心。请重新选择已登记的工作主题。';
        else if(query.has('objectId')&&centerId!=='ONTO')route.error='对象引用只适用于本体中心。';
        else Object.assign(route,{center:centerId,page,objectId:query.has('objectId')?query.get('objectId'):null});
      }
    }
  }
  function urlFor(file,center,page,objectId){
    const url=new URL(file,location.href);url.search='';url.hash='';
    url.searchParams.set('embed','dsh');url.searchParams.set('center',center);url.searchParams.set('page',page);
    if(center==='ONTO'&&objectId)url.searchParams.set('objectId',objectId);
    return url;
  }
  function sync(center,page,objectId){if(!enabled)return;const url=urlFor(location.pathname,center,page,objectId);if(url.href!==location.href)history.replaceState(null,'',url);}
  function registerDirtyCheck(check){if(enabled)Object.defineProperty(window,'MetaOntoOSEmbed',{value:Object.freeze({hasUnsavedChanges:()=>Boolean(check())}),configurable:true});}
  const bufferKey=center=>'metaontoos-dsh-form-buffer-'+center+'-'+encodeURIComponent(bufferOwner);
  function readBuffer(center){try{return JSON.parse(sessionStorage.getItem(bufferKey(center))||'null');}catch(_){return null;}}
  function writeBuffer(center,data){try{if(data)sessionStorage.setItem(bufferKey(center),JSON.stringify(data));else sessionStorage.removeItem(bufferKey(center));}catch(_){/* Existing beforeunload and host close guards still protect this document. */}}
  function createStorageGuard(key,{isDirty,apply,onUpdate,onConflict,select}){
    let baseline;try{baseline=localStorage.getItem(key);}catch(_){baseline=null;}
    const conflict=()=>{onConflict();return false;};
    const token=raw=>select?JSON.stringify(select(JSON.parse(raw||'null'))):raw;
    function refresh(){
      const current=localStorage.getItem(key);if(token(current)===token(baseline)){baseline=current;return true;}
      if(isDirty())return conflict();
      let value;try{value=JSON.parse(current||'null');}catch(_){return conflict();}
      if(!apply(value))return conflict();baseline=current;onUpdate();return true;
    }
    function write(value){const current=localStorage.getItem(key);if(token(current)!==token(baseline))return conflict();const encoded=JSON.stringify(value);localStorage.setItem(key,encoded);baseline=encoded;return true;}
    window.addEventListener('storage',event=>{if(event.storageArea===localStorage&&(event.key===key||event.key===null))refresh();});
    return Object.freeze({refresh,write,snapshot:()=>token(baseline)});
  }
  window.DshEmbed=Object.freeze({enabled,route:Object.freeze(route),appRoutes,dataReady:true,sync,urlFor,registerDirtyCheck,readBuffer,writeBuffer,createStorageGuard});
})();
