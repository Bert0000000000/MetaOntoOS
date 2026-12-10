import test from 'node:test';
import assert from 'node:assert/strict';
import {semanticComponentDriver,dataText,dataButton,findDataElement} from './semantic-component-driver.mjs';

const driver=semanticComponentDriver();
const modelRef={modelId:'demo-ontology',version:'1.1',digest:'a'.repeat(64)};
const field=(id,key,name,type='string')=>({id,key,name,type,origin:'source'});
const materialFields=[field('property-poc-material-code','code','物料编码'),field('property-poc-material-name','name','物料名称'),field('property-poc-material-safety-stock','safety_stock','安全库存量','number')];
const materialExtraFields=Array.from({length:11},(_,index)=>field(`property-poc-material-extra-${index}`,`extra_${index}`,`扩展字段${index}`));
const materialReleaseFields10=[materialFields[0],materialFields[1],materialFields[2],...materialExtraFields];
const materialReleaseFields11=[...materialReleaseFields10,field('property-poc-material-replenish','replenish','补货策略')];
const object=(id,name,properties)=>({id,key:id.replace(/^object-poc-/,''),name,parentId:'',description:'',identifier:'',lifecycle:[],semanticRefs:[],properties});
const source={schemaVersion:2,working:{objects:[object('object-poc-material','物料',materialFields),object('object-poc-inventory','库存情况',[field('property-poc-inv-id','id','库存编号'),field('property-poc-inv-available','available','可用库存','number')]),object('object-poc-warehouse','仓库',[field('property-poc-wh-id','id','仓库编号')]),object('object-poc-supplier','供应商',[field('property-poc-supplier-id','id','供应商编号')]),object('object-poc-bom','BOM',[field('property-poc-bom-id','id','BOM 编号')])],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},semantics:{items:[]},releases:[
 {objectId:'object-poc-material',version:'1.0',publication:'formal',publishedAt:'2026-11-01T00:00:00Z',snapshot:{objects:[{id:'object-poc-material',properties:materialReleaseFields10}]}},
 {objectId:'object-poc-material',version:'1.1',publication:'formal',publishedAt:'2026-12-01T00:00:00Z',snapshot:{objects:[{id:'object-poc-material',properties:materialReleaseFields11}]}},
 {objectId:'object-poc-inventory',version:'1.0',publication:'formal',publishedAt:'2026-11-01T00:00:00Z',snapshot:{}},
 {objectId:'object-poc-warehouse',version:'1.0',publication:'formal',publishedAt:'2026-11-01T00:00:00Z',snapshot:{}},
 {objectId:'object-poc-supplier',version:'1.0',publication:'formal',publishedAt:'2026-11-01T00:00:00Z',snapshot:{}},
 {objectId:'object-poc-bom',version:'1.0',publication:'formal',publishedAt:'2026-11-01T00:00:00Z',snapshot:{}},
]};
const activeDefinition={modelId:'demo-ontology',version:'1.1',objectTypes:[],relationTypes:[],sections:{source}};
const activeRecord={definition:activeDefinition,revision:8,status:'published',digest:'a'.repeat(64)};
const kernel={activeModel:async()=>activeRecord};
const row=(recordId='MAT-3004',values={},identityStatus='present',missingFields=[])=>({recordId,canonicalRowId:'canonical-'+recordId,values,rawValues:Object.fromEntries(Object.entries(values).map(([key,value])=>[key,String(value)])),identityStatus,missingFields,updatedAt:'2026-12-02T00:00:00Z',provenance:{sourceId:'source-1',dataSetId:'dataset-1',sheet:'物料',originalRow:2,bindingIds:['binding-1'],sha256:'b'.repeat(64)},state:{businessIdentityKey:'[[\"property-poc-material-code\",\"string\",\"MAT-3004\"]]',identitySchemaFingerprint:'c'.repeat(64),platformSchemaFingerprint:'d'.repeat(64),definitionFingerprint:'e'.repeat(64),revision:2,updatedAt:'2026-12-02T00:00:00Z'}});
const fieldsFor=(typeId)=>typeId==='object-poc-inventory'?[field('property-poc-inv-id','id','库存编号'),field('property-poc-inv-available','available','可用库存','number')]:typeId==='object-poc-supplier'?[field('property-poc-supplier-id','id','供应商编号')]:typeId==='object-poc-warehouse'?[field('property-poc-wh-id','id','仓库编号')]:materialFields;
function resultFor(input,matchingCount,totalRows=matchingCount,rows){
 const fields=fieldsFor(input.objectId);
 return {objectId:input.objectId,mode:'published',modelVersion:input.version,revision:3,readAt:'2026-12-02T00:00:00Z',complete:true,page:input.page,pageSize:input.pageSize,totalRows,matchingCount,rows:rows??[row('MAT-3004',input.objectId==='object-poc-material'?{'property-poc-material-code':'MAT-3004','property-poc-material-name':'精密行星减速机','property-poc-material-safety-stock':8}:{'property-poc-inv-id':'INV-0003','property-poc-inv-available':25})],sums:{},aggregates:{},fields,evidence:{scannedRows:totalRows,totalRows,complete:true,duplicateRecordIds:[],missingIdentityRows:0,sources:[]},limits:{maxFilters:10,maxAggregates:10,maxRows:50000,maxPageSize:100,requestBytes:16384,responseBytes:2097152,decimalDigits:100,decimalScale:100,decimalExponent:100,sumDigits:110}};
}
const makeQuery=(overrides={})=>{const calls=[],query={async query(input){calls.push(input);const count=input.objectId==='object-poc-material'?24:input.objectId==='object-poc-inventory'?48:8;return resultFor(input,count,count,overrides.rows?.(input,count));}};return {query,calls};};

test('the release explorer opens 物料 v1.1, then switches to 库存 v1.0 without any item.model contract',async()=>{
 const {query,calls}=makeQuery();
 const view=driver.mount(driver.ReleaseObjectExplorer,{kernel,query});await view.flush();
 assert.deepEqual(calls[0],{objectId:'object-poc-material',mode:'published',version:'1.1',page:1,pageSize:20,filters:[]});
 const text=dataText(view.tree);
 assert.match(text,/对象发布 v1\.1/);
 assert.match(text,/共 24 条匹配/);
 assert.match(text,/物料编码/);
 assert.match(text,/MAT-3004/);
 assert.equal(text.includes('INVALID_SEMANTIC_RESPONSE'),false);
 dataButton(view.tree,'库存情况').props.onClick();await view.flush();
 assert.deepEqual(calls.at(-1),{objectId:'object-poc-inventory',mode:'published',version:'1.0',page:1,pageSize:20,filters:[]});
 assert.match(dataText(view.tree),/共 48 条匹配/);
 view.unmount();
});

test('empty results distinguish a filtered miss from a release with no rows, and identity-missing rows stay visible',async()=>{
 const missView=driver.mount(driver.ReleaseObjectExplorer,{kernel,query:{async query(input){return resultFor(input,0,24,[])}}});await missView.flush();
 const missText=dataText(missView.tree);
 assert.match(missText,/当前过滤条件没有匹配记录/);
 assert.match(missText,/这不是发布失败/);
 assert.equal(missText.includes('INVALID_SEMANTIC_RESPONSE'),false);
 missView.unmount();
 const emptyView=driver.mount(driver.ReleaseObjectExplorer,{kernel,query:{async query(input){return resultFor(input,0,0,[])}}});await emptyView.flush();
 assert.match(dataText(emptyView.tree),/当前对象发布版本没有可读取记录/);
 emptyView.unmount();
 const missing=driver.mount(driver.ReleaseObjectExplorer,{kernel,query:{async query(input){return resultFor(input,1,1,[row('MAT-3004',{},'missing',['property-poc-material-code'])])}}});await missing.flush();
 assert.match(dataText(missing.tree),/身份缺失/);
 assert.match(dataText(missing.tree),/缺失/);
 missing.unmount();
});

test('release errors use business copy and keep the raw code inside technical details',async()=>{
 const query={async query(){throw Object.assign(Error('发布版本不存在'),{code:'RELEASE_NOT_FOUND',status:404});}};
 const view=driver.mount(driver.ReleaseObjectExplorer,{kernel,query});await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/该对象发布版本不存在或已归档/);
 assert.match(text,/RELEASE_NOT_FOUND/);
 assert.equal(text.includes('INVALID_SEMANTIC_RESPONSE'),false);
 view.unmount();
});

test('paginated release rows are page-level versioned and carry no item.model',()=>{
 const {buildReleaseObjectPage}=driver;
 const input={objectId:'object-poc-material',mode:'published',version:'1.1',page:1,pageSize:20,filters:[]};
 const result=resultFor(input,24,24);
 const page=buildReleaseObjectPage(result,{typeId:'object-poc-material',typeName:'物料',activeModelVersion:'1.1',releaseVersion:'1.1'});
 assert.equal(page.releaseVersion,'1.1');
 assert.equal(page.activeModelVersion,'1.1');
 assert.equal(page.rows.length,1);
 assert.equal(Object.hasOwn(page.rows[0],'model'),false);
 assert.equal(page.fields[0].name,'物料编码');
});

test('the ontology data preview uses the object-release plane and keeps masked fields out',async()=>{
 const calls=[];
 const query={async query(input){calls.push(input);const rows=Array.from({length:5},(_,index)=>row('MAT-300'+index,{'property-poc-material-code':'MAT-300'+index,'property-poc-material-name':'物料 '+index}));const result=resultFor(input,24,24,rows);return {...result,fields:materialFields.slice(0,2)};}};
 const view=driver.mount(driver.OntologyObjectDataPreview,{kernel,query,modelId:'demo-ontology',version:'1.1',objectId:'object-poc-material'},{descendants:[driver.ReleaseObjectDataPreview]});await view.flush();
 assert.deepEqual(calls[0],{objectId:'object-poc-material',mode:'published',version:'1.1',page:1,pageSize:5});
 const text=dataText(view.tree);
 assert.match(text,/对象发布 v1\.1/);
 assert.match(text,/5 \/ 共 24 条记录/);
 assert.match(text,/MAT-3004/);
 assert.equal(text.includes('安全库存'),false,'masked fields must not be rebuilt by the preview');
 assert.equal(text.includes('INVALID_SEMANTIC_RESPONSE'),false);
 view.unmount();
});

test('the data center objects entry prefers the release explorer when kernel and query are wired',async()=>{
 const driver2=semanticComponentDriver();
 const {query}=makeQuery();
 const service={catalog:async()=>({items:[],pagination:{page:1,pageSize:25,total:0,totalPages:0}}),directory:async()=>({items:[],pagination:{page:1,pageSize:25,total:0,totalPages:0}}),coverage:async()=>({items:[]})};
 const view=driver2.mount(driver2.DataCenterPage,{service,integration:{},semantic:undefined,mapping:undefined,recognition:undefined,records:undefined,kernel,query},{descendants:[driver2.ReleaseObjectExplorer]});
 await view.flush();
 dataButton(view.tree,'业务对象').props.onClick();await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/业务对象 · 对象发布数据面/);
 assert.match(text,/对象发布 v1\.1/);
 assert.equal(text.includes('数据中心语义服务尚未接入'),false);
 view.unmount();
});

const safetyId='property-poc-material-safety-stock';
function maskResult(input,{fields,hiddenFields}){
 const base=resultFor(input,24);
 return {...base,fields,...(hiddenFields===undefined?{}:{hiddenFields})};
}

test('admin sees all release fields and no mask lock',async()=>{
 const query={async query(input){return maskResult(input,{fields:materialReleaseFields11,hiddenFields:[]});}};
 const view=driver.mount(driver.ReleaseObjectExplorer,{kernel,query});await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/15 个字段全部可见/);
 assert.equal(text.includes('🔒'),false);
 assert.equal(text.includes('掩码信息不可用'),false);
 view.unmount();
});

test('viewer 1.1 sees 14 readable fields plus a locked safety-stock field; missing signal is neutral',async()=>{
 const viewerFields=materialReleaseFields11.filter(field=>field.id!==safetyId);
 const viewer=driver.mount(driver.ReleaseObjectExplorer,{kernel,query:{async query(input){return maskResult(input,{fields:viewerFields,hiddenFields:[safetyId,'安全库存量']});}}});await viewer.flush();
 assert.match(dataText(viewer.tree),/当前身份可见 14 个字段，另有 1 个因权限掩码：🔒 安全库存量/);
 viewer.unmount();
 const neutral=driver.mount(driver.ReleaseObjectExplorer,{kernel,query:{async query(input){return maskResult(input,{fields:viewerFields});}}});await neutral.flush();
 const neutralText=dataText(neutral.tree);
 assert.match(neutralText,/掩码信息不可用/);
 assert.equal(neutralText.includes('全部可见'),false);
 neutral.unmount();
});

test('viewer on 1.0 sees 13 readable fields plus the locked safety-stock field',async()=>{
 const kernel10={activeModel:async()=>({definition:{...activeDefinition,sections:{source:{...source,releases:source.releases.filter(release=>release.objectId!=='object-poc-material'||release.version==='1.0')}}},revision:8,status:'published',digest:'a'.repeat(64)})};
 const viewerFields=materialReleaseFields10.filter(field=>field.id!==safetyId);
 const query={async query(input){return maskResult(input,{fields:viewerFields,hiddenFields:[safetyId]});}};
 const view=driver.mount(driver.ReleaseObjectExplorer,{kernel:kernel10,query});await view.flush();
 assert.match(dataText(view.tree),/当前身份可见 13 个字段，另有 1 个因权限掩码：🔒 安全库存量/);
 view.unmount();
});