import React,{useEffect,useState} from 'react';
import type {OntologyKernelService} from '../../../contracts/ontology-kernel.ts';
import {safeTaskId} from '../recognition/review-state';
import {ontologyObjectFromHash} from '../../../contracts/agent-chart.mjs';
import {isLegacyArchiveHash} from '../archive/archive-link.ts';
import {OntologyModelWorkspace} from './OntologyModelWorkspace';
import type {ModelWorkspaceSession} from './workspace-state.ts';

const legacyLink=()=>typeof window!=='undefined'&&Boolean(safeTaskId(window.location.hash)||ontologyObjectFromHash(window.location.hash));
const archiveLink=()=>typeof window!=='undefined'&&isLegacyArchiveHash(window.location.hash);
/**
 * The single ontology center. Phase 1 keeps the existing model/legacy tabs and mounts the read-only
 * archive only behind the explicit `#ontology-archive` hash; Phase 3 removes the legacy tab and turns
 * the archive into the only old-entry surface.
 */
export function OntologyCenterPage({service,identityKey,legacy,archive,session}:{service:OntologyKernelService;identityKey?:string;legacy:React.ReactNode;archive?:React.ReactNode;session?:ModelWorkspaceSession}){
 const archiveAvailable=archive!==undefined;
 const [tab,setTab]=useState<'model'|'legacy'|'archive'>(()=>archiveAvailable&&archiveLink()?'archive':legacyLink()?'legacy':'model');
 const [legacyOpened,setLegacyOpened]=useState(()=>legacyLink());
 const [archiveOpened,setArchiveOpened]=useState(()=>archiveAvailable&&archiveLink());
 useEffect(()=>{if(typeof window==='undefined')return;const navigate=()=>{if(archiveAvailable&&archiveLink()){setArchiveOpened(true);setTab('archive');}else if(legacyLink()){setLegacyOpened(true);setTab('legacy');}};window.addEventListener('hashchange',navigate);return()=>window.removeEventListener('hashchange',navigate);},[archiveAvailable]);
 return <div className="ontology-center-page"><nav className="model-center-tabs" aria-label="本体中心入口"><button type="button" aria-pressed={tab==='model'} onClick={()=>setTab('model')}>本体模型</button><button type="button" aria-pressed={tab==='legacy'} onClick={()=>{setLegacyOpened(true);setTab('legacy');}}>既有建模</button></nav><section hidden={tab!=='model'} aria-label="本体模型工作区容器"><OntologyModelWorkspace service={service} identityKey={identityKey} session={session}/></section>{legacyOpened&&<section hidden={tab!=='legacy'} aria-label="既有建模工作区"><p className="model-legacy-note">既有建模管理原有对象、识别和图表功能。此处定义与本体模型版本分别管理。</p>{legacy}</section>}{archiveAvailable&&archiveOpened&&<section hidden={tab!=='archive'} aria-label="既有建模只读归档"><p className="model-legacy-note">既有建模已冻结为只读归档；旧写入口返回 410，数据可从旧记录查看或导出。</p>{archive}</section>}</div>;
}
