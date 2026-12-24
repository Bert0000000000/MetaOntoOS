import React,{useEffect,useRef,useState} from 'react';
import type {DataCatalogQuery,DataService} from '../../contracts/data.ts';
import type {RecognitionService} from '../../contracts/recognition.ts';
import type {DataIntegrationService} from '../../contracts/data-integration.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {DataPage} from './DataPage';
import {DataSourceManager} from './DataSourceManager';
import {DataDatasetCreator} from './DataDatasetCreator';
import {DataDatasetPanel} from './DataDatasetPanel';
import type {SemanticDataService} from '../../contracts/semantic-data.ts';
import type {OntologyKernelService} from '../../contracts/ontology-kernel.ts';
import type {RegistrationContextService} from '../../contracts/registration-context.ts';
import type {PlatformRecordsService} from '../../contracts/platform-records.ts';
import {SemanticDataExplorer} from './SemanticDataExplorer';
import {ReleaseObjectExplorer} from './ReleaseObjectExplorer';
import type {ObjectQueryService} from '../../services/http-object-query-service';
import type {DataMappingService} from '../../contracts/data-mapping.ts';
import {DataMappingPanel} from './DataMappingPanel';
import {MappingRunPanel} from './MappingRunPanel';
import {SemanticWorkspaceGate} from './SemanticWorkspaceGate';
import {DcPageHead} from './DataCenterUI';
import {DataAddWizard} from './DataAddWizard';
import {DataServiceWorkspace} from './DataServiceWorkspace';
import {DataOperationsWorkspace} from './DataOperationsWorkspace';

type Work='catalog'|'access'|'objects'|'issues'|'operations'|'runs'|'mapping'|'service';
export type DataCenterArea=Work;
const dataCenterAreas:readonly Work[]=['catalog','access','objects','issues','operations','runs','mapping','service'];
const works:{id:Exclude<Work,'mapping'>;name:string}[]=[
  {id:'catalog',name:'数据目录'},{id:'access',name:'数据接入'},{id:'objects',name:'业务对象'},{id:'issues',name:'待处理'},{id:'operations',name:'数据运算'},{id:'runs',name:'运行记录'},{id:'service',name:'数据服务'},
];
export function DataCenterPage({service,integration,semantic,mapping,recognition,records,kernel,query,registrationContext,recoveryKey,readOnly=false,initialObject,initialArea}:{service:DataService;integration:DataIntegrationService;semantic?:SemanticDataService;mapping?:DataMappingService;recognition?:RecognitionService;records?:PlatformRecordsService;kernel?:OntologyKernelService;query?:ObjectQueryService;registrationContext?:RegistrationContextService;recoveryKey?:string;readOnly?:boolean;initialObject?:{objectId:string;modelId?:string;version?:string};initialArea?:DataCenterArea}) {
  const {Button}=useWorkbenchUI();
  const identity=useRef({service,integration,semantic,mapping,recoveryKey,generation:0});
  if(identity.current.service!==service||identity.current.integration!==integration||identity.current.semantic!==semantic||identity.current.mapping!==mapping||identity.current.recoveryKey!==recoveryKey)identity.current={service,integration,semantic,mapping,recoveryKey,generation:identity.current.generation+1};
  const owner=identity.current;
  const catalogView=useRef<{owner:typeof owner;query:DataCatalogQuery;search:string}>({owner,query:{page:1,pageSize:25},search:''});
  if(catalogView.current.owner!==owner)catalogView.current={owner,query:{page:1,pageSize:25},search:''};
  const landingArea=initialArea&&dataCenterAreas.includes(initialArea)?initialArea:undefined;
  const [work,setWork]=useState<{owner:typeof owner;id:Work}|null>(initialObject?{owner,id:'objects'}:landingArea?{owner,id:landingArea}:null),[wizard,setWizard]=useState<{source:'file'|'http';sourceId?:string;previousAssetId?:string}|null>(null),[dataset,setDataset]=useState<{owner:typeof owner;id:string}|null>(null),[creating,setCreating]=useState<typeof owner|null>(null);
 // A #data-object= deep link opens the read-only business-object surface; the explorer verifies the
 // object against the published catalog before showing anything.
 useEffect(()=>{if(initialObject&&semantic)setWork({owner,id:'objects'});},[owner,semantic,initialObject]);
  const [directory,setDirectory]=useState<{owner:typeof owner;epoch:number;assetId?:string;notice?:string}|null>(null);
  const current=work?.owner===owner?work.id:'catalog',selectedDataset=dataset?.owner===owner?dataset.id:null,assetDirectory=directory?.owner===owner?directory:null;
  const refresh=(assetId?:string,notice?:string)=>setDirectory(v=>({owner,epoch:v?.owner===owner?v.epoch+1:1,assetId,notice}));
  const navigate=(id:Work)=>{setDataset(null);setCreating(null);setWork({owner,id});};
  const openDataset=(id:string)=>{setDataset({owner,id});setCreating(null);};
  const [mappingFor,setMappingFor]=useState<{assetId?:string;datasetId?:string}|null>(null);
  const openMapping=(target?:{assetId?:string;datasetId?:string})=>{setMappingFor(target??null);navigate('mapping');};
  const openObjects=()=>navigate('objects');
  const openIssues=()=>navigate('issues');
  // The file-add wizard reads the kernel active model; this page has no legacy ontology reader.
  const addData=(source:'file'|'http'='file',sourceId?:string,previousAssetId?:string)=>{if(recognition&&kernel)setWizard({source,sourceId,previousAssetId});else setCreating(owner);};
  const workspace=<section className="moo-data-center" data-testid="data-center" data-metaontoos-main="DATA"><nav className="moo-data-work-nav" aria-label="数据中心任务入口">{works.map(item=><Button key={item.id} size="sm" variant="ghost" aria-current={current===item.id&&!selectedDataset?'page':undefined} onClick={()=>navigate(item.id)}>{item.name}</Button>)}{!readOnly&&<Button className="moo-data-new-dataset" size="sm" variant="primary" onClick={()=>addData()}>添加数据</Button>}</nav>
    <div className="moo-data-center-content" data-metaontoos-input-bounds key={owner.generation}>{selectedDataset?<DataDatasetPanel key={selectedDataset} service={integration} datasetId={selectedDataset} onBack={()=>{setDataset(null);setWork({owner,id:'catalog'});refresh();}} onChanged={()=>refresh()}/>:current==='catalog'?<><p className="moo-data-center-notice" role="status" hidden={!assetDirectory?.notice}>{assetDirectory?.notice}</p><DataPage key={assetDirectory?.epoch??0} service={service} recognition={recognition} registrationContext={registrationContext} recoveryKey={recoveryKey} readOnly={readOnly} openAssetId={assetDirectory?.assetId} onOpenIntegration={openDataset} onOpenMapping={mapping?(assetId?:string)=>openMapping(assetId?{assetId}:undefined):undefined} onOpenIssues={mapping?openIssues:undefined} onOpenObjects={semantic||(kernel&&query)?openObjects:undefined} onNewVersion={id=>addData('file',undefined,id)} mapping={mapping} integration={integration} view={catalogView.current} onViewChange={value=>{catalogView.current={owner,...value};}}/></>
      :current==='access'?<DataSourceManager service={integration} onOpenDataset={openDataset} onAddData={(mode,sourceId)=>{addData(mode==='http'?'http':'file',sourceId);}}/>
      :current==='mapping'?<SemanticWorkspaceGate service={semantic} identityKey={recoveryKey} title="关联业务对象" onOpenSources={()=>navigate('access')} onOpenFiles={()=>navigate('catalog')}><section className="moo-data-workspace" data-metaontoos-scroll><DcPageHead eyebrow="数据中心 / 业务关联" title="关联业务对象" description="选择一份数据与已发布的业务类型，核对字段和检查结果后再明确确认。" back={()=>navigate('catalog')} backLabel="返回数据目录"/><DataMappingPanel service={mapping!} identityKey={recoveryKey} initialAssetId={mappingFor?.assetId} initialDatasetId={mappingFor?.datasetId} onOpenDataset={openDataset} onOpenSemantic={openObjects}/></section></SemanticWorkspaceGate>
      :current==='objects'?(!semantic&&kernel&&query&&!initialObject?<ReleaseObjectExplorer kernel={kernel} query={query} identityKey={recoveryKey} onOpenDataset={openDataset}/>:<SemanticWorkspaceGate service={semantic} identityKey={recoveryKey} title="业务对象" onOpenSources={()=>navigate('access')} onOpenFiles={()=>navigate('catalog')}><SemanticDataExplorer service={semantic!} records={records} kernel={kernel} identityKey={recoveryKey} onOpenDataset={openDataset} initialObject={initialObject}/></SemanticWorkspaceGate>)
      :current==='issues'?<SemanticWorkspaceGate service={semantic} identityKey={recoveryKey} title="待处理" onOpenSources={()=>navigate('access')} onOpenFiles={()=>navigate('catalog')}><MappingRunPanel service={mapping!} identityKey={recoveryKey} mode="governance" integration={integration} onOpenDataset={openDataset} onOpenSemantic={openObjects}/></SemanticWorkspaceGate>
      :current==='runs'?<SemanticWorkspaceGate service={semantic} identityKey={recoveryKey} title="运行记录" onOpenSources={()=>navigate('access')} onOpenFiles={()=>navigate('catalog')}><MappingRunPanel service={mapping!} identityKey={recoveryKey} mode="runs" integration={integration} dataService={service} onOpenDataset={openDataset} onOpenSemantic={openObjects} onOpenAsset={id=>{setWork({owner,id:'catalog'});refresh(id);}}/></SemanticWorkspaceGate>
      :current==='operations'?<DataOperationsWorkspace service={service} integration={integration} mapping={mapping} onOpenAsset={id=>{setWork({owner,id:'catalog'});refresh(id);}}/>
      :current==='service'?<DataServiceWorkspace service={semantic} dataService={service} integration={integration}/>
      :<section className="moo-data-workspace" data-metaontoos-scroll><DcPageHead eyebrow="数据中心" title="数据中心" description="数据还没有接入当前工作区。" actions={<Button variant="outline" onClick={openIssues}>查看待处理</Button>}/></section>}</div>
    {wizard&&recognition&&kernel&&<DataAddWizard service={service} integration={integration} recognition={recognition} kernel={kernel} recoveryKey={recoveryKey} initialSource={wizard.source} initialSourceId={wizard.sourceId} previousAssetId={wizard.previousAssetId} onClose={()=>setWizard(null)} onCompleted={({assetIds,datasetIds,purpose})=>{setWizard(null);const count=assetIds.length||datasetIds.length;refresh(assetIds[0],`已保存 ${count} 份数据，服务端读回确认。`);if(purpose==='associate')openMapping(datasetIds[0]?{datasetId:datasetIds[0]}:{assetId:assetIds[0]});else if(datasetIds[0])openDataset(datasetIds[0]);else navigate('catalog');}}/>}
    {creating===owner&&<DataDatasetCreator service={integration} onClose={()=>setCreating(null)} onCreated={value=>{refresh();openDataset(value.dataset.id);}} onImported={result=>{setCreating(null);setDataset(null);setWork({owner,id:'catalog'});refresh(result.assetIds[0],`文件导入已由服务端确认，${result.assetIds.length} 项资产可读${result.reusedAssets?`，已有内容复用 ${result.reusedAssets} 次`:''}。`);}}/>}
  </section>;
  return workspace;
}
