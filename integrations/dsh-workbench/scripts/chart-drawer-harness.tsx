import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {AgentChartView,AgentPathView,ChartDrawerHost,openChartObject} from '../src/metaontoos-charts';
import chartStyles from '../src/metaontoos-charts.css';
import type {DataPreviewRequest,DataPreviewResult} from '../../../frontend/packages/workbench/src/contracts/ontology-modeling.ts';

const readAt='2026-10-17T03:00:00.000Z';
const chart={schemaVersion:1 as const,kind:'metaontoos-chart' as const,chart:'bar' as const,title:'各对象属性数量',unit:'个',points:[
 {label:'业务伙伴',value:3,target:{kind:'ontology-object' as const,objectId:'partner'}},
 {label:'客户',value:2,target:{kind:'ontology-object' as const,objectId:'customer'}},
 {label:'合同',value:4,target:{kind:'ontology-object' as const,objectId:'contract'}},
 {label:'物料',value:2,target:{kind:'ontology-object' as const,objectId:'material'}},
 {label:'供应商',value:1,target:{kind:'ontology-object' as const,objectId:'supplier'}},
],source:{kind:'ontology-model' as const,label:'本体草稿 · 属性数量',revision:9,readAt}};
const snapshot={schemaVersion:1,revision:9,updatedAt:readAt,source:'database',model:{schemaVersion:2,working:{
 objects:[
  {id:'partner',name:'业务伙伴',key:'partner',parentId:'',description:'跨业务对象描述示例，不限定首个业务场景。',identifier:'partner_id',lifecycle:['active','inactive'],example:'示例伙伴',semanticRefs:[{semanticId:'partner-semantic',version:'__draft__'}],properties:[
   {id:'p1',name:'伙伴名称',key:'name',type:'string',origin:'source',required:true,description:'伙伴的法定名称',example:'示例公司',semanticId:'partner-name',semanticIdVersion:'v1'},
   {id:'p2',name:'伙伴等级',key:'level',type:'enum',origin:'platform',required:false,description:'合作等级',enumSemanticId:'level-enum',enumSemanticIdVersion:'v2'},
   {id:'p3',name:'最近交易额',key:'lastAmount',type:'number',origin:'derived',required:false,description:'由交易记录推导'},
  ]},
  {id:'customer',name:'客户',key:'customer',parentId:'',description:'客户对象',identifier:'customer_id',lifecycle:['active'],semanticRefs:[],properties:[{id:'c1',name:'客户名称',key:'name',type:'string',origin:'source',required:true,description:''},{id:'c2',name:'客户编号',key:'code',type:'string',origin:'source',required:true,description:''}]},
  {id:'contract',name:'合同',key:'contract',parentId:'',description:'合同对象',identifier:'contract_id',lifecycle:[],semanticRefs:[],properties:[]},
  {id:'material',name:'物料',key:'material',parentId:'',description:'物料对象',identifier:'material_id',lifecycle:[],semanticRefs:[],properties:[]},
  {id:'supplier',name:'供应商',key:'supplier',parentId:'',description:'供应商对象',identifier:'supplier_id',lifecycle:[],semanticRefs:[],properties:[]},
 ],
 relations:[
  {id:'r1',name:'拥有客户',from:'partner',to:'customer',cardinality:'1..n',description:'业务伙伴可以拥有多个客户。'},
  {id:'r2',name:'合作供应商',from:'supplier',to:'partner',cardinality:'0..n',description:''},
  {id:'r3',name:'签订合同',from:'customer',to:'contract',cardinality:'0..n',description:''},
 ],
 actions:[{id:'a1',objectId:'partner',name:'创建伙伴',key:'create',goal:'建立伙伴档案'}],
 flows:[{id:'f1',objectId:'partner',name:'伙伴入驻',key:'onboard',description:'从资料录入到生效'}],
 bindings:[{id:'b1',objectId:'partner',name:'CRM 伙伴映射',key:'crmPartner',sourceId:'crm',sourceEntity:'accounts'}],
 rules:[{id:'rule1',objectId:'partner',name:'名称必填',key:'requiredName',condition:'name != null'}],
 identityRules:[{id:'ir1',objectId:'partner',name:'伙伴身份',key:'partnerIdentity',matchPolicy:'按伙伴编码匹配'}],
 valueRules:[],
},sources:[{id:'crm',name:'CRM 系统'}],semantics:{items:[
 {id:'partner-semantic',draft:{name:'业务伙伴'},versions:[]},
 {id:'partner-name',draft:null,versions:[{version:'v1',snapshot:{name:'伙伴名称'}}]},
 {id:'level-enum',draft:null,versions:[{version:'v2',snapshot:{name:'伙伴等级'}}]},
]},releases:[]}};
const params=new URLSearchParams(location.search);
const instancePreview={revision:9,mode:'draft' as const,modelVersion:null,objectId:'partner',status:'available' as const,message:'只读来源副本，按来源并列展示。',sources:[{
 bindingId:'b1',sourceId:'crm',sourceName:'CRM 系统',sourceEntity:'accounts',sourceUpdatedAt:'2026-10-17T02:45:00.000Z',example:false,adapter:'persisted-registered-source-copy' as const,status:'available' as const,message:'读取数据库中已登记的来源副本。',missingFields:[],
 rows:[
  {recordId:'BP-001',updatedAt:'2026-10-17T02:30:00.000Z',values:{p1:'示例伙伴有限公司',p2:'金牌',p3:1280000},missingFields:[]},
  {recordId:'BP-002',updatedAt:'2026-10-17T02:35:00.000Z',values:{p1:'第二伙伴',p2:'银牌',p3:640000},missingFields:[]},
 ],
}]};
const pathFixture={schemaVersion:1 as const,kind:'metaontoos-path' as const,mode:'ontology' as const,status:'complete' as const,title:'业务伙伴 → 合同',nodes:[
 {objectId:'partner',label:'业务伙伴',key:'partner'},{objectId:'customer',label:'客户',key:'customer'},{objectId:'contract',label:'合同',key:'contract'},
],edges:[
 {relationId:'r1',label:'拥有客户',from:'partner',to:'customer',traversal:'forward' as const,cardinality:'1..n'},
 {relationId:'r3',label:'签订合同',from:'customer',to:'contract',traversal:'forward' as const,cardinality:'0..n'},
],source:{kind:'ontology-model' as const,label:'本体关系路径 · 建模定义',revision:9,readAt}};
async function loadSnapshot(signal?:AbortSignal){
 await new Promise<void>((resolve,reject)=>{const timer=setTimeout(resolve,220);signal?.addEventListener('abort',()=>{clearTimeout(timer);reject(new DOMException('aborted','AbortError'));},{once:true});});
 if(params.get('error')==='1')throw new Error('业务服务暂时不可用，请重试。');
 if(params.get('missing')==='1')return {...snapshot,model:{...snapshot.model,working:{...snapshot.model.working,objects:snapshot.model.working.objects.filter(object=>object.id!=='partner')}}};
 return snapshot;
}
async function loadPreview(request:DataPreviewRequest,signal?:AbortSignal):Promise<DataPreviewResult>{
 await new Promise<void>((resolve,reject)=>{const timer=setTimeout(resolve,160);signal?.addEventListener('abort',()=>{clearTimeout(timer);reject(new DOMException('aborted','AbortError'));},{once:true});});
 if(params.get('instanceError')==='1'&&request.mode==='draft')throw new Error('来源副本暂时不可用，请重试。');
 return instancePreview;
}
function App(){
 const [theme,setTheme]=useState<'light'|'dark'>('light');
 React.useEffect(()=>{document.documentElement.dataset.dsDarkTheme=theme==='dark'?'':'false';document.documentElement.dataset.theme=theme;},[theme]);
 return <div className="verify-shell">
  <style>{`:root{color-scheme:light;--dsw-alias-bg-base:#fff;--dsw-alias-bg-module-platform:#f5f8fa;--dsw-alias-label-primary:#17242e;--dsw-alias-label-secondary:#66727d;--dsw-alias-border-l3:#d9e0e5;--dsw-alias-brand-primary:#087ea4;--moo-color-accent:#087ea4;--moo-color-accent-soft:#e8f5f8;--moo-color-surface:#fff;--moo-color-canvas:#f7f9fb;--moo-color-text:#17242e;--moo-color-text-secondary:#66727d;--moo-color-border:#d9e0e5}
  html[data-theme=dark]{color-scheme:dark;--dsw-alias-bg-base:#23272f;--dsw-alias-bg-module-platform:#1b1f26;--dsw-alias-label-primary:#f6f7f9;--dsw-alias-label-secondary:#a8b0bb;--dsw-alias-border-l3:#424954;--dsw-alias-brand-primary:#58c4dc;--moo-color-accent:#58c4dc;--moo-color-accent-soft:#173d46;--moo-color-surface:#2b3039;--moo-color-canvas:#242932;--moo-color-text:#f6f7f9;--moo-color-text-secondary:#a8b0bb;--moo-color-border:#424954}
  *{box-sizing:border-box}body{margin:0;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-primary);font-family:Inter,"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
  .verify-shell{min-height:100vh;display:grid;grid-template-columns:220px minmax(0,1fr);background:var(--dsw-alias-bg-module-platform)}
  .verify-side{padding:22px 16px;background:var(--dsw-alias-bg-base);border-right:1px solid var(--dsw-alias-border-l3)}
  .verify-side strong{display:block;font-size:15px;margin-bottom:18px}.verify-side p{margin:10px 0;color:var(--dsw-alias-label-secondary);font-size:12px}.verify-chat{min-width:0;max-width:780px;padding:34px 32px 80px}.verify-chat>header{display:flex;justify-content:space-between;align-items:center;margin-bottom:22px}.verify-chat h1{margin:0;font-size:18px}.verify-chat header button{border:1px solid var(--dsw-alias-border-l3);border-radius:8px;background:var(--dsw-alias-bg-base);color:inherit;padding:6px 10px;font:inherit;font-size:11px;cursor:pointer}.verify-assistant{padding:16px 18px;border:1px solid var(--dsw-alias-border-l3);border-radius:12px;background:var(--dsw-alias-bg-base)}.verify-assistant p{margin:0;font-size:13px;color:var(--dsw-alias-label-secondary)}.moo-agent-chart{margin-top:0}
  @media(max-width:700px){.verify-shell{display:block}.verify-side{display:none}.verify-chat{padding:18px 14px 60px}.verify-chat h1{font-size:16px}}`}</style>
  <aside className="verify-side"><strong>dsh</strong><p>会话与工具结果</p><p>图表在当前对话中展示</p></aside>
  <main className="verify-chat"><header><h1>本体分析对话</h1><button type="button" onClick={()=>setTheme(value=>value==='light'?'dark':'light')}>切换主题</button></header>
   <div className="verify-assistant"><p>已按当前授权读取本体草稿。点击图表中的数据可查看对象详情。</p>
    <AgentChartView chart={chart} canNavigate onOpen={id=>openChartObject(id,'verify@1')}/>
    <AgentPathView path={pathFixture} canNavigate onOpen={id=>openChartObject(id,'verify@1')}/>
   </div>
   <ChartDrawerHost identityKey={()=>'verify@1'} subscribe={()=>()=>{}} loadSnapshot={loadSnapshot} preview={loadPreview}/>
  </main>
 </div>;
}
const host=document.getElementById('root')!;createRoot(host).render(<><style>{chartStyles}</style><App/></>);
