import React,{useEffect,useState} from 'react';
import type {OntologyKernelService} from '../../../contracts/ontology-kernel.ts';
import {safeTaskId} from '../recognition/review-state';
import {ontologyObjectFromHash} from '../../../contracts/agent-chart.mjs';
import {OntologyModelWorkspace} from './OntologyModelWorkspace';
import type {ModelWorkspaceSession} from './workspace-state.ts';

const legacyLink=()=>typeof window!=='undefined'&&Boolean(safeTaskId(window.location.hash)||ontologyObjectFromHash(window.location.hash));
/** Keep the model session mounted across center tabs, including uncertain writes. */
export function OntologyCenterPage({service,identityKey,legacy,session}:{service:OntologyKernelService;identityKey?:string;legacy:React.ReactNode;session?:ModelWorkspaceSession}){
 const [tab,setTab]=useState<'model'|'legacy'>(()=>legacyLink()?'legacy':'model');
 const [legacyOpened,setLegacyOpened]=useState(()=>legacyLink());
 useEffect(()=>{if(typeof window==='undefined')return;const navigate=()=>{if(legacyLink()){setLegacyOpened(true);setTab('legacy');}};window.addEventListener('hashchange',navigate);return()=>window.removeEventListener('hashchange',navigate);},[]);
 return <div className="ontology-center-page"><nav className="model-center-tabs" aria-label="本体中心入口"><button type="button" aria-pressed={tab==='model'} onClick={()=>setTab('model')}>本体模型</button><button type="button" aria-pressed={tab==='legacy'} onClick={()=>{setLegacyOpened(true);setTab('legacy');}}>既有建模</button></nav><section hidden={tab!=='model'} aria-label="本体模型工作区容器"><OntologyModelWorkspace service={service} identityKey={identityKey} session={session}/></section>{legacyOpened&&<section hidden={tab!=='legacy'} aria-label="既有建模工作区"><p className="model-legacy-note">既有建模管理原有对象、识别和图表功能。此处定义与本体模型版本分别管理。</p>{legacy}</section>}</div>;
}
