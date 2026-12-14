import React, { useEffect, useMemo, useRef } from 'react';
import markup from '../../../../docs/prototypes/orbit/index.html?source';
import styles from '../../../../docs/prototypes/orbit/orbit.css?source';
import effects from '../../../../docs/prototypes/orbit/orbit-effects.js?source';
import script from '../../../../docs/prototypes/orbit/orbit.js?source';
import { serializeOrbitValue } from './ontology-orbit-model';
import { useOntologyOrbit } from './use-ontology-orbit';

export function OrbitHome({onOpenCenter}:{onOpenCenter:(id:string)=>void}) {
  const model=useOntologyOrbit(),frame=useRef<HTMLIFrameElement>(null),ui=useRef<unknown>(null),restored=useRef(false);
  if(!restored.current){restored.current=true;try{ui.current=JSON.parse(window.sessionStorage.getItem('metaontoos-platform-orbit-ui-v1')||'null');}catch{ui.current=null;}}
  const origin=window.location.origin;
  const document=useMemo(()=>{
    const bootstrap=`window.MetaOntoOSOrbitInput=${serializeOrbitValue(model)};window.MetaOntoOSOrbitInitial=${serializeOrbitValue(ui.current)};window.MetaOntoOSOrbitBridge=${serializeOrbitValue(origin)};`;
    return markup.replace('<html lang="zh-CN">','<html lang="zh-CN" data-metaontoos-platform-orbit="true">')
      .replace('<title>MetaOntoOS · 本体星图效果稿</title>','<title>HuntianOS · 平台首页</title>')
      .replace('aria-label="全模型示例统计"','aria-label="全部已发布对象类型统计，仅统计当前生效版本"')
      .replace('<link rel="stylesheet" href="orbit.css">',`<style>${styles}</style>`)
      .replace('<script src="orbit-effects.js" defer></script>',`<script>${effects.replace(/<\/script/gi,'<\\/script')}</script>`)
      .replace('<script src="orbit.js" defer></script>',`<script>${bootstrap}</script>`)
      .replace('</body>',`<script>${script.replace("input.source==='saved'?'当前本体模型 · 本地原型数据':'本体中心初始示例'","input.source==='seed'?'本体中心初始示例':'全部已发布对象类型 · 草稿不计入'").replace(/<\/script/gi,'<\\/script')}</script></body>`);
  },[model,origin]);
  useEffect(()=>{
    const receive=(event:MessageEvent)=>{
      if(event.source!==frame.current?.contentWindow||event.origin!==origin)return;
      if(event.data?.type==='metaontoos:orbit-state'){
        if(model.status!=='ready')return;
        ui.current=event.data.state;
        try{window.sessionStorage.setItem('metaontoos-platform-orbit-ui-v1',JSON.stringify(ui.current));}catch{/* UI still remains available in memory. */}
      }
      else if(event.data?.type==='metaontoos:orbit-manage')onOpenCenter('ONTO');
    };
    window.addEventListener('message',receive);
    return ()=>window.removeEventListener('message',receive);
  },[onOpenCenter,origin,model.status]);
  return <section className="moo-home__orbit" data-metaontoos-main="HOME" data-metaontoos-orbit-home="true" aria-label="全部本体星图">
    <iframe ref={frame} name="metaontoos:platform-home-orbit" data-testid="platform-home-orbit" title="平台首页 · 全部本体" srcDoc={document} referrerPolicy="same-origin" />
  </section>;
}
