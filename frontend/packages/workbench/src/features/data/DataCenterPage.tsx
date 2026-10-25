import React,{useRef,useState} from 'react';
import type {DataService} from '../../contracts/data.ts';
import type {RecognitionService} from '../../contracts/recognition.ts';
import type {OntologyService} from '../../contracts/ontology.ts';
import type {DataIntegrationService} from '../../contracts/data-integration.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {DataPage} from './DataPage';
import {DataSourceManager} from './DataSourceManager';
import {DataDatasetCreator} from './DataDatasetCreator';
import {DataDatasetPanel} from './DataDatasetPanel';
import type {SemanticDataService} from '../../contracts/semantic-data.ts';
import {SemanticDataExplorer} from './SemanticDataExplorer';

type Work='assets'|'sources'|'compute'|'jobs'|'operations';
const works:{id:Work;name:string;open:boolean;description:string}[]=[
  {id:'assets',name:'数据资产',open:true,description:''},{id:'sources',name:'数据源',open:true,description:''},
  {id:'compute',name:'查询与计算',open:false,description:'过滤、聚合、关联、转换和结果数据集将在后续模块开放。'},
  {id:'jobs',name:'作业与质量',open:false,description:'通用调度、质量规则与告警将在后续模块开放。当前 HTTP 同步和查询运行可从具体数据资产查看。'},
  {id:'operations',name:'存取与操作',open:false,description:'平台记录存取、源系统业务操作及回执将在后续模块开放。'},
];
export function DataCenterPage({service,integration,semantic,recognition,ontology,recoveryKey}:{service:DataService;integration:DataIntegrationService;semantic?:SemanticDataService;recognition?:RecognitionService;ontology?:OntologyService;recoveryKey?:string}) {
  const {Button}=useWorkbenchUI();
  const identity=useRef({service,integration,semantic,recoveryKey,generation:0});
  if(identity.current.service!==service||identity.current.integration!==integration||identity.current.semantic!==semantic||identity.current.recoveryKey!==recoveryKey)identity.current={service,integration,semantic,recoveryKey,generation:identity.current.generation+1};
  const owner=identity.current;
  const [work,setWork]=useState<{owner:typeof owner;id:Work}|null>(null),[dataset,setDataset]=useState<{owner:typeof owner;id:string}|null>(null),[creating,setCreating]=useState<typeof owner|null>(null);
  const [directory,setDirectory]=useState<{owner:typeof owner;epoch:number;assetId?:string;notice?:string}|null>(null);
  const [assetMode,setAssetMode]=useState<{owner:typeof owner;semantic:boolean}|null>(null);
  const current=work?.owner===owner?work.id:'assets',selectedDataset=dataset?.owner===owner?dataset.id:null,assetDirectory=directory?.owner===owner?directory:null;
  const refresh=(assetId?:string,notice?:string)=>setDirectory(v=>({owner,epoch:v?.owner===owner?v.epoch+1:1,assetId,notice}));
  const openDataset=(id:string)=>{setDataset({owner,id});setCreating(null);setAssetMode({owner,semantic:false});};
  return <section className="moo-data-center" data-testid="data-center" data-metaontoos-main="DATA"><nav className="moo-data-work-nav" aria-label="数据中心工作入口">{works.map(item=><Button key={item.id} size="sm" variant="ghost" aria-current={current===item.id&&!selectedDataset?'page':undefined} onClick={()=>{setWork({owner,id:item.id});setDataset(null);setCreating(null);}}>{item.name}{!item.open&&!(item.id==='compute'&&semantic)?' · 未开放':''}</Button>)}<Button className="moo-data-new-dataset" size="sm" variant="primary" onClick={()=>setCreating(owner)}>新建数据集</Button></nav>
    <div className="moo-data-center-content" key={owner.generation}>{selectedDataset?<DataDatasetPanel key={selectedDataset} service={integration} datasetId={selectedDataset} onBack={()=>{setDataset(null);setWork({owner,id:'assets'});refresh();}} onChanged={()=>refresh()}/>:current==='assets'?<>{semantic&&<nav className="moo-semantic-asset-nav" aria-label="数据资产类别"><Button size="sm" variant="ghost" aria-pressed={!(assetMode?.owner===owner&&assetMode.semantic)} onClick={()=>setAssetMode({owner,semantic:false})}>文件与接口</Button><Button size="sm" variant="ghost" aria-pressed={assetMode?.owner===owner&&assetMode.semantic} onClick={()=>setAssetMode({owner,semantic:true})}>本体数据</Button></nav>}{semantic&&assetMode?.owner===owner&&assetMode.semantic?<SemanticDataExplorer service={semantic} identityKey={recoveryKey}/>:<><p className="moo-data-center-notice" role="status" hidden={!assetDirectory?.notice}>{assetDirectory?.notice}</p><DataPage key={assetDirectory?.epoch??0} service={service} recognition={recognition} ontology={ontology} recoveryKey={recoveryKey} openAssetId={assetDirectory?.assetId} onOpenIntegration={openDataset}/></>}</>:current==='sources'?<DataSourceManager service={integration} onOpenDataset={openDataset}/>:current==='compute'&&semantic?<><p className="moo-semantic-query-notice">当前支持按已发布模型、版本与类型查询对象／关系；聚合与路径查询将在后续扩展。</p><SemanticDataExplorer service={semantic} identityKey={recoveryKey}/></>:<section className="moo-data-workspace" data-metaontoos-scroll><h1>{works.find(w=>w.id===current)?.name}</h1><p className="moo-data-badge">未开放</p><p>{works.find(w=>w.id===current)?.description}</p></section>}</div>
    {creating===owner&&<DataDatasetCreator service={integration} onClose={()=>setCreating(null)} onCreated={value=>{refresh();openDataset(value.dataset.id);}} onImported={result=>{setCreating(null);setDataset(null);setWork({owner,id:'assets'});setAssetMode({owner,semantic:false});refresh(result.assetIds[0],`文件导入已由服务端确认，${result.assetIds.length} 项资产可读${result.reusedAssets?`，已有内容复用 ${result.reusedAssets} 次`:''}。`);}}/>}
  </section>;
}
