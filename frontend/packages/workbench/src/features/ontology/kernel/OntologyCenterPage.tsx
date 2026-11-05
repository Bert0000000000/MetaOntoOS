import React,{useEffect,useState} from 'react';
import type {OntologyKernelService} from '../../../contracts/ontology-kernel.ts';
import {safeTaskId} from '../recognition/review-state';
import {ontologyObjectFromHash} from '../../../contracts/agent-chart.mjs';
import {isLegacyArchiveHash} from '../archive/archive-link.ts';
import {OntologyModelWorkspace} from './OntologyModelWorkspace';
import type {ModelWorkspaceSession} from './workspace-state.ts';
import type {BusinessPage,ObjectTab} from './workbench/record-templates.ts';

/** Deep links that still have to fall back to the legacy page until their new surface ships. */
const legacyLink=()=>typeof window!=='undefined'&&Boolean(safeTaskId(window.location.hash));
const archiveLink=()=>typeof window!=='undefined'&&isLegacyArchiveHash(window.location.hash);
const objectLink=()=>typeof window!=='undefined'?ontologyObjectFromHash(window.location.hash):undefined;
/**
 * The single ontology center. Phase 3 routes chart object deep links into the kernel workbench
 * (`#ontology-object=<id>` → object type), keeps the read-only archive behind `#ontology-archive`,
 * and leaves `#ontology-recognition=` on the legacy page until the in-workbench recognition tool
 * lands. Phase 3 finishes by removing the legacy tab entirely.
 */
export function OntologyCenterPage({
 service,identityKey,legacy,archive,session,
 initialPage,initialTab,initialObjectId,onOpenDataCenter,onOpenRecognition,dataPreview,dataCenterImpact,
}:{
 service:OntologyKernelService;identityKey?:string;legacy:React.ReactNode;archive?:React.ReactNode;session?:ModelWorkspaceSession;
 initialPage?:BusinessPage;initialTab?:ObjectTab;initialObjectId?:string;
 onOpenDataCenter?:()=>void;onOpenRecognition?:()=>void;dataPreview?:React.ReactNode;dataCenterImpact?:React.ReactNode;
}){
 const archiveAvailable=archive!==undefined;
 const [tab,setTab]=useState<'model'|'legacy'|'archive'>(()=>archiveAvailable&&archiveLink()?'archive':legacyLink()?'legacy':'model');
 const [legacyOpened,setLegacyOpened]=useState(()=>legacyLink());
 const [archiveOpened,setArchiveOpened]=useState(()=>archiveAvailable&&archiveLink());
 const [objectId,setObjectId]=useState(()=>initialObjectId??objectLink()??'');
 useEffect(()=>{if(typeof window==='undefined')return;const navigate=()=>{
  if(archiveAvailable&&archiveLink()){setArchiveOpened(true);setTab('archive');return;}
  // Chart/AI object deep links belong to the single kernel workbench, never the legacy page.
  const linkedObject=objectLink();if(linkedObject!==undefined){setObjectId(linkedObject);setTab('model');return;}
  if(legacyLink()){setLegacyOpened(true);setTab('legacy');}
 };window.addEventListener('hashchange',navigate);return()=>window.removeEventListener('hashchange',navigate);},[archiveAvailable]);
 return <div className="ontology-center-page"><nav className="model-center-tabs" aria-label="本体中心入口"><button type="button" aria-pressed={tab==='model'} onClick={()=>setTab('model')}>本体模型</button><button type="button" aria-pressed={tab==='legacy'} onClick={()=>{setLegacyOpened(true);setTab('legacy');}}>既有建模</button></nav><section hidden={tab!=='model'} aria-label="本体模型工作区容器"><OntologyModelWorkspace key={'model:'+objectId} service={service} identityKey={identityKey} session={session} initialPage={initialPage} initialTab={initialTab} initialObjectId={objectId} onOpenDataCenter={onOpenDataCenter} onOpenRecognition={onOpenRecognition} dataPreview={dataPreview} dataCenterImpact={dataCenterImpact}/></section>{legacyOpened&&<section hidden={tab!=='legacy'} aria-label="既有建模工作区"><p className="model-legacy-note">既有建模管理原有对象、识别和图表功能。此处定义与本体模型版本分别管理。</p>{legacy}</section>}{archiveAvailable&&archiveOpened&&<section hidden={tab!=='archive'} aria-label="既有建模只读归档"><p className="model-legacy-note">既有建模已冻结为只读归档；旧写入口返回 410，数据可从旧记录查看或导出。</p>{archive}</section>}</div>;
}
