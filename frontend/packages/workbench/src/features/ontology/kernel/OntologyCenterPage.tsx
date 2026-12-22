import React,{useEffect,useState} from 'react';
import type {OntologyKernelService} from '../../../contracts/ontology-kernel.ts';
import type {RecognitionService} from '../../../contracts/recognition.ts';
import type {OntologyDataPreviewContent} from '../../data/OntologyObjectDataPreview.tsx';
import {safeTaskId} from '../recognition/review-state';
import {ontologyObjectFromHash} from '../../../contracts/agent-chart.mjs';
import {isLegacyArchiveHash} from '../archive/archive-link.ts';
import {OntologyModelWorkspace} from './OntologyModelWorkspace';
import {OntologyLifecycleStudio} from './OntologyLifecycleStudio';
import {RecognitionToolPanel} from './workbench/RecognitionToolPanel.tsx';
import type {ModelWorkspaceSession} from './workspace-state.ts';
import type {BusinessPage,ObjectTab} from './workbench/record-templates.ts';
import type {ModelImpactRender} from '../../../contracts/model-impact-injection.ts';

/** `#ontology-recognition` opens the in-workbench tool; the id form opens one recognition task. */
const recognitionLink=():{taskId?:string}|undefined=>{
 if(typeof window==='undefined')return undefined;
 const taskId=safeTaskId(window.location.hash);if(taskId)return {taskId};
 return /^#ontology-recognition$/.test(window.location.hash)?{}:undefined;
};
const archiveLink=()=>typeof window!=='undefined'&&isLegacyArchiveHash(window.location.hash);
const objectLink=()=>typeof window!=='undefined'?ontologyObjectFromHash(window.location.hash):undefined;
const clearLegacyHash=()=>{try{if(typeof window!=='undefined'&&archiveLink())window.history.replaceState(null,'',window.location.pathname+window.location.search);}catch{/* Hash clearing is optional. */}};
/**
 * The single ontology center. Phase 3 removed the second legacy tab: the object-centered kernel
 * workbench is the only authoring entry; `#ontology-object=`/`#ontology-recognition=` route into it,
 * and the frozen legacy data is reachable only through the explicitly hashed read-only archive.
 */
export function OntologyCenterPage({
 service,identityKey,archive,session,recognition,
 initialPage,initialTab,initialObjectId,onOpenDataCenter,onOpenRecognition,dataPreview,dataCenterImpact,canWrite,
}:{
 service:OntologyKernelService;identityKey?:string;archive?:React.ReactNode;session?:ModelWorkspaceSession;recognition?:RecognitionService;
 initialPage?:BusinessPage;initialTab?:ObjectTab;initialObjectId?:string;
 onOpenDataCenter?:()=>void;onOpenRecognition?:()=>void;dataPreview?:OntologyDataPreviewContent;dataCenterImpact?:ModelImpactRender;
 canWrite?:boolean;
}){
 const archiveAvailable=archive!==undefined;
 const [tab,setTab]=useState<'model'|'archive'>(()=>archiveAvailable&&archiveLink()?'archive':'model');
 const [archiveOpened,setArchiveOpened]=useState(()=>archiveAvailable&&archiveLink());
 const [objectId,setObjectId]=useState(()=>initialObjectId??objectLink()??'');
 const [recognitionTaskId,setRecognitionTaskId]=useState(()=>recognitionLink()?.taskId);
 const [recognitionOpen,setRecognitionOpen]=useState(()=>recognitionLink()!==undefined);
 const [studioRecognitionOpen,setStudioRecognitionOpen]=useState(false);
 const legacyRoute=recognitionOpen||objectId!==''||initialPage!==undefined||initialTab!==undefined;
 useEffect(()=>{if(typeof window==='undefined')return;const navigate=()=>{
  if(archiveAvailable&&archiveLink()){setArchiveOpened(true);setTab('archive');return;}
  // Every authoring/deep-link route always lands in the single kernel workbench.
  const linkedObject=objectLink();if(linkedObject!==undefined)setObjectId(linkedObject);
  const linkedRecognition=recognitionLink();
  if(linkedRecognition!==undefined){setRecognitionTaskId(linkedRecognition.taskId);setRecognitionOpen(true);}
  setTab('model');
 };window.addEventListener('hashchange',navigate);return()=>window.removeEventListener('hashchange',navigate);},[archiveAvailable]);
 const closeArchive=()=>{setArchiveOpened(false);setTab('model');clearLegacyHash();};
 // The nine-tab Studio owns the authoring surface. Opening file recognition from it must not
 // unmount the Studio and discard an unsaved draft, so its overlay is rendered alongside it.
 const openRecognitionFromStudio=()=>{if(recognition)setStudioRecognitionOpen(true);else onOpenRecognition?.();};
 return <div className="ontology-center-page" data-metaontoos-main="ONTO">
  <section hidden={tab!=='model'} aria-label="本体中心">
   {!legacyRoute&&<><OntologyLifecycleStudio key={'studio:'+(identityKey??'')} service={service} identityKey={identityKey} canWrite={canWrite} onOpenRecognition={recognition||onOpenRecognition?openRecognitionFromStudio:undefined}/>{studioRecognitionOpen&&recognition&&<RecognitionToolPanel service={recognition} kernel={service} onClose={()=>setStudioRecognitionOpen(false)} identityKey={identityKey}/>}</>}
   <div hidden={!legacyRoute} data-legacy-workbench="true"><OntologyModelWorkspace key={'model:'+objectId} service={service} identityKey={identityKey} session={session} initialPage={initialPage} initialTab={initialTab} initialObjectId={objectId} onOpenDataCenter={onOpenDataCenter} onOpenRecognition={onOpenRecognition} recognition={recognition} initialRecognitionTaskId={recognitionTaskId} initialRecognitionOpen={recognitionOpen} dataPreview={dataPreview} dataCenterImpact={dataCenterImpact} canWrite={canWrite}/></div>
  </section>
  {archiveAvailable&&archiveOpened&&<section hidden={tab!=='archive'} aria-label="既有建模只读归档"><div className="moo-object-actions"><button type="button" className="model-secondary" onClick={closeArchive}>返回本体列表</button></div><p className="model-legacy-note">既有建模已冻结为只读归档；旧写入口返回 410，数据可在此查阅或由导出脚本导出。</p>{archive}</section>}
 </div>;
}
