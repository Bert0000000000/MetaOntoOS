import test from 'node:test';
import assert from 'node:assert/strict';
import {dataComponentDriver,findDataElement,dataButton,dataText} from './data-component-driver.mjs';
import {dataDetail} from './data-fixtures.mjs';
import {httpSource,sourceList,inspection,dataset} from './data-integration-fixtures.mjs';

const driver=dataComponentDriver(),pick=(view,label)=>findDataElement(view.tree,e=>e.type==='button'&&dataText(e).includes(label));
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const task={id:'task-1',revision:1,createdAt:'2026-10-29T00:00:00.000Z',updatedAt:'2026-10-29T00:00:00.000Z',status:'parsed',selections:[],files:[{id:'file-1',name:'设备台账.xlsx',sha256:'a'.repeat(64),size:3,format:'xlsx',parser:'xlsx',status:'parsed',availableSheets:[],tables:[{sheet:'设备台账',headerRow:1,columnStart:1,rowCount:3,dataRowCount:2,columnCount:2,sampledRows:2,sampleLimit:100,rows:[{row:2,values:['E1','空压机']},{row:3,values:['E2','输送线']}],columns:[{column:1,name:'编码',nonEmpty:2,distinct:2,types:{}},{column:2,name:'名称',nonEmpty:2,distinct:2,types:{}}]}],blocks:[],warnings:[]}],runs:[],candidates:[],questions:[],targetModelRevision:4};
const activeRecord={definition:{modelId:'supply',version:'1',objectTypes:[{id:'equipment',properties:[]}],relationTypes:[]},revision:4,status:'published',digest:'a'.repeat(64)};
// Phase 4: data-center model reads go to the kernel active model, never the legacy snapshot.
const kernel={models:async()=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'1',items:[{modelId:'supply',version:'1',digest:activeRecord.digest,revision:4,status:'published',active:true}],pagination:{page:1,pageSize:20,total:1,totalPages:1}}),model:async()=>activeRecord};

test('upload wizard previews parsed sheets, asks for a purpose and confirms saved assets',async()=>{
 const uploads=[],registers=[],reads=[],done=[];
 const recognition={create:async input=>{uploads.push(input);return task;}};
 const service={register:async input=>{registers.push(input);return{requestId:input.requestId,taskId:'task-1',taskRevision:1,modelRevision:4,registered:[{fileId:'file-1',sourceId:null,dataSetId:'d'.repeat(64),assetIds:['asset-1'],entities:[{id:'设备台账',sheet:'设备台账',fields:['编码','名称']}]}]};},get:async id=>{reads.push(id);return dataDetail;}};
 const view=driver.mount(driver.DataAddWizard,{service,recognition,kernel,onClose(){},onCompleted:value=>done.push(value)});await view.flush();
 assert.match(dataText(view.tree),/选择来源/);
 findDataElement(view.tree,e=>e.props['aria-label']==='选择数据文件').props.onChange({target:{files:[{name:'设备台账.xlsx',size:3,arrayBuffer:async()=>new Uint8Array([1,2,3]).buffer}]}});await view.flush();
 dataButton(view.tree,'预览内容').props.onClick();await view.flush();
 assert.equal(uploads.length,1);assert.ok(uuid.test(uploads[0].requestId));assert.equal(uploads[0].entry,'upload');
 assert.match(dataText(view.tree),/设备台账/);assert.match(dataText(view.tree),/预览前 2 行/);
 dataButton(view.tree,'选择用途').props.onClick();await view.flush();
 const radios=[];findDataElement(view.tree,e=>{if(e.props?.type==='radio'&&e.props.name==='add-purpose')radios.push(e);return false;});
 radios[1].props.onChange({target:{}});await view.flush();
 dataButton(view.tree,'核对保存').props.onClick();await view.flush();
 dataButton(view.tree,'确认保存').props.onClick();await view.flush();
 assert.equal(registers.length,1);assert.equal(registers[0].taskId,'task-1');assert.equal(registers[0].taskRevision,1);assert.equal(registers[0].modelRevision,4);assert.deepEqual(registers[0].files,[{fileId:'file-1',sheets:['设备台账'],includeDocument:false}]);assert.deepEqual(reads,['asset-1']);
 assert.match(dataText(view.tree),/已保存 1 份数据/);
 dataButton(view.tree,'继续关联业务对象').props.onClick();
 assert.deepEqual(done,[{assetIds:['asset-1'],datasetIds:[],purpose:'associate'}]);view.unmount();
});


test('the wizard can add data from an authorized connection and read it back',async()=>{
 const created=[],done=[];
 const integration={sources:async()=>sourceList,inspectSource:async()=>inspection,createDataset:async input=>{created.push(input);return{dataset:{...dataset,id:'d'.repeat(64),name:input.name,sourceId:input.sourceId,status:'active'},source:httpSource,columns:[],runs:[],canManage:true};},getDataset:async id=>({dataset:{...dataset,id,name:'接口订单',sourceId:httpSource.id,status:'active'},source:httpSource,columns:[],runs:[],canManage:true})};
 const view=driver.mount(driver.DataAddWizard,{service:{},integration,recognition:{},kernel:{},onClose(){},onCompleted:value=>done.push(value)});await view.flush();
 pick(view,'已授权的业务接口').props.onClick();await view.flush();
 findDataElement(view.tree,e=>e.props?.name==='add-source').props.onChange({target:{value:httpSource.id}});await view.flush();
 dataButton(view.tree,'检查并预览').props.onClick();await view.flush();
 assert.match(dataText(view.tree),/样本 1 条/);
 findDataElement(view.tree,e=>e.props?.name==='add-dataset-name').props.onChange({target:{value:'接口订单'}});await view.flush();
 dataButton(view.tree,'选择用途').props.onClick();await view.flush();
 dataButton(view.tree,'核对保存').props.onClick();await view.flush();
 dataButton(view.tree,'确认保存').props.onClick();await view.flush();
 assert.equal(created.length,1);assert.equal(created[0].name,'接口订单');assert.equal(created[0].sourceId,httpSource.id);assert.equal(created[0].mode,'copy');assert.deepEqual(created[0].fields,inspection.fields);assert.ok(uuid.test(created[0].requestId));
 assert.match(dataText(view.tree),/已保存 1 份数据/);
 dataButton(view.tree,'查看数据').props.onClick();
 assert.deepEqual(done,[{assetIds:[],datasetIds:['d'.repeat(64)],purpose:'save'}]);view.unmount();
});

test('saving a new version sends the previous asset identity with the registration',async()=>{
 const registers=[],previousAssetId='a'.repeat(64)+'.t.'+Buffer.from('设备台账','utf8').toString('base64url');
 const recognition={create:async()=>task};
 const service={register:async input=>{registers.push(input);return{requestId:input.requestId,taskId:'task-1',taskRevision:1,modelRevision:4,registered:[{fileId:'file-1',sourceId:null,dataSetId:'d'.repeat(64),assetIds:['asset-2'],entities:[]}]};},get:async()=>dataDetail};
 const view=driver.mount(driver.DataAddWizard,{service,recognition,kernel,previousAssetId,onClose(){},onCompleted(){}});await view.flush();
 assert.match(dataText(view.tree),/正在为原数据保存新版本/);
 findDataElement(view.tree,e=>e.props['aria-label']==='选择数据文件').props.onChange({target:{files:[{name:'设备台账.xlsx',size:3,arrayBuffer:async()=>new Uint8Array([1,2,3]).buffer}]}});await view.flush();
 dataButton(view.tree,'预览内容').props.onClick();await view.flush();dataButton(view.tree,'选择用途').props.onClick();await view.flush();
 dataButton(view.tree,'核对保存').props.onClick();await view.flush();dataButton(view.tree,'确认保存').props.onClick();await view.flush();
 assert.equal(registers.length,1);assert.equal(registers[0].previousAssetId,previousAssetId);view.unmount();
});

// Phase 4: the wizard reads the kernel active model only. A kernel failure is surfaced in Chinese and
// never falls back to the legacy ontology snapshot (there is no legacy loader prop at all).
test('a failed kernel active-model read fails explicitly without the legacy fallback',async()=>{
 const registers=[],failing={models:async()=>{throw Error('kernel down');}};
 const recognition={create:async()=>task};
 const service={register:async input=>{registers.push(input);return{requestId:input.requestId,taskId:'task-1',taskRevision:1,modelRevision:4,registered:[]};},get:async()=>dataDetail};
 const view=driver.mount(driver.DataAddWizard,{service,recognition,kernel:failing,onClose(){},onCompleted(){}});await view.flush();
 findDataElement(view.tree,e=>e.props['aria-label']==='选择数据文件').props.onChange({target:{files:[{name:'设备台账.xlsx',size:3,arrayBuffer:async()=>new Uint8Array([1,2,3]).buffer}]}});await view.flush();
 dataButton(view.tree,'预览内容').props.onClick();await view.flush();
 assert.match(dataText(view.tree),/无法读取本体内核模型目录/);
 assert.equal(registers.length,0,'a failed kernel read must not reach the legacy path');
 view.unmount();
});
