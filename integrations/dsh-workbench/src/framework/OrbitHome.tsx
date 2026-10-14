import React, { useEffect, useMemo, useRef } from 'react';
import markup from '../../../../docs/prototypes/orbit/index.html?source';
import styles from '../../../../docs/prototypes/orbit/orbit.css?source';
import script from '../../../../docs/prototypes/orbit/orbit.js?source';
import { serializeOrbitValue } from './ontology-orbit-model';
import { useOntologyOrbit } from './use-ontology-orbit';

export function OrbitHome({onOpenCenter}:{onOpenCenter:(id:string)=>void}) {
  const model=useOntologyOrbit(),frame=useRef<HTMLIFrameElement>(null),ui=useRef<unknown>(null);
  const origin=window.location.origin;
  const document=useMemo(()=>{
    const bootstrap=`window.MetaOntoOSOrbitInput=${serializeOrbitValue(model)};window.MetaOntoOSOrbitInitial=${serializeOrbitValue(ui.current)};window.MetaOntoOSOrbitBridge=${serializeOrbitValue(origin)};`;
    return markup.replace('<html lang="zh-CN">','<html lang="zh-CN" data-metaontoos-platform-orbit="true">')
      .replace('<link rel="stylesheet" href="orbit.css">',`<style>${styles}</style>`)
      .replace('<script src="orbit.js" defer></script>',`<script>${bootstrap}</script>`)
      .replace('</body>',`<script>${script.replace(/<\/script/gi,'<\\/script')}</script></body>`);
  },[model,origin]);
  useEffect(()=>{
    const receive=(event:MessageEvent)=>{
      if(event.source!==frame.current?.contentWindow||event.origin!==origin)return;
      if(event.data?.type==='metaontoos:orbit-state')ui.current=event.data.state;
      else if(event.data?.type==='metaontoos:orbit-manage')onOpenCenter('ONTO');
    };
    window.addEventListener('message',receive);
    return ()=>window.removeEventListener('message',receive);
  },[onOpenCenter,origin]);
  return <section className="moo-home__orbit" data-metaontoos-main="HOME" data-metaontoos-orbit-home="true" aria-label="全部本体对象星图">
    <iframe ref={frame} name="metaontoos:platform-home-orbit" data-testid="platform-home-orbit" title="平台首页 · 全部本体对象" srcDoc={document} referrerPolicy="same-origin" />
  </section>;
}
