import test from 'node:test';
import assert from 'node:assert/strict';
import {integrationComponentDriver,findDataElement,countDataElements,dataText,dataButton} from './data-integration-component-driver.mjs';
import {dataComponentDriver} from './data-component-driver.mjs';
import {sourceList,pgSourceId,pgConfig,pgSource,pgSourceList,pgInspection,pgDiscovery,pgNoKeyTable,pgCheck,pgDataset,pgDatasetDetail,postgresCapabilities} from './data-integration-fixtures.mjs';
import {dataCatalog,dataDetail} from './data-fixtures.mjs';

const driver=integrationComponentDriver();
const change=(view,name,value)=>{const element=findDataElement(view.tree,item=>item.props.name===name);assert.ok(element,name);element.props.onChange({target:{value}});};
const submit=view=>{const form=findDataElement(view.tree,item=>item.type==='form');assert.ok(form);form.props.onSubmit({preventDefault(){}});};

function postgresManager(overrides={}){
  return {
    sources:async()=>({...sourceList,items:[],canManage:true}),
    datasets:async()=>({items:[],canManage:true}),
    postgresSources:async()=>pgSourceList,
    checkPostgresSource:async()=>pgInspection,
    discoverPostgresSource:async()=>pgDiscovery,
    createDataset:async()=>pgDatasetDetail,
    ...overrides,
  };
}

test('PostgreSQL capability matrix declares reads available and every write operation unavailable',()=>{
  const view=driver.mount(driver.DataConnectorCapabilities,{capability:postgresCapabilities});
  const text=dataText(view.tree);
  for(const label of ['校验配置','连接检查','结构发现','读取数据','增量同步','删除记录','更新插入','写入数据'])assert.ok(text.includes(label),label);
  assert.equal(countDataElements(view.tree,element=>element.type?.name==='DcTag'&&element.props.children==='可用'),4);
  assert.equal(countDataElements(view.tree,element=>element.type?.name==='DcTag'&&element.props.children==='不可用'),4);
  assert.match(text,/未声明的写入、增量、删除或更新能力不会出现在操作入口中/);
  view.unmount();
});

test('PostgreSQL source editor validates the config with spec and saves only a credential reference',async()=>{
  const specs=[],created=[],saved=[];
  const service={
    specPostgresConfig:async input=>{specs.push(input);return{connector:{type:'postgresql',version:1},config:pgConfig,capabilities:postgresCapabilities};},
    createPostgresSource:async input=>{created.push(input);return pgSource;},
  };
  const view=driver.mount(driver.DataPostgresSourceEditor,{service,options:{...pgSourceList,items:[],credentials:[{id:'pg-key',name:'数据库只读凭据',version:2}]},onSaved:value=>saved.push(value),onClose(){}});
  change(view,'pg-source-name','业务数据库');change(view,'pg-source-host',' 127.0.0.1 ');change(view,'pg-source-port','56422');change(view,'pg-source-database','postgres');change(view,'pg-source-user','reader');change(view,'pg-source-credential','pg-key');await view.flush();
  dataButton(view.tree,'校验配置').props.onClick();await view.flush();
  assert.equal(specs.length,1);assert.equal(specs[0].config.host,'127.0.0.1');assert.equal(specs[0].config.auth.credentialRef,'pg-key');
  assert.match(dataText(view.tree),/配置校验通过/);
  const declared=findDataElement(view.tree,element=>element.type?.name==='DataConnectorCapabilities');assert.ok(declared);
  assert.equal(declared.props.capability.operations.write,false);assert.equal(declared.props.capability.operations.read,true);
  submit(view);await view.flush();
  assert.equal(created.length,1);assert.equal(created[0].name,'业务数据库');assert.equal(created[0].config.host,'127.0.0.1');
  assert.equal(created[0].config.auth.kind,'password');assert.equal(created[0].config.auth.credentialRef,'pg-key');assert.equal(created[0].config.password,undefined);
  assert.equal(created[0].connector.type,'postgresql');assert.match(created[0].requestId,/^[0-9a-f-]{36}$/);assert.equal(saved.length,1);view.unmount();
});

test('read-only users can inspect the PostgreSQL form but cannot submit or verify anything',()=>{
  const view=driver.mount(driver.DataPostgresSourceEditor,{service:{},source:pgSource,options:{...pgSourceList,canManage:false,credentials:[]},onSaved(){},onClose(){}});
  assert.match(dataText(view.tree),/完整数据读写权限/);
  assert.equal(dataButton(view.tree,'保存来源').props.disabled,true);
  assert.equal(dataButton(view.tree,'校验配置').props.disabled,true);
  assert.equal(findDataElement(view.tree,item=>item.props.name==='pg-source-host').props.disabled,true);
  assert.equal(findDataElement(view.tree,item=>item.props.name==='pg-source-credential').props.disabled,true);view.unmount();
});

test('PostgreSQL source actions discover tables and expose the server capability matrix',async()=>{
  const calls=[];
  const service=postgresManager({
    checkPostgresSource:async(id,input)=>{calls.push(['check',id,input]);return pgInspection;},
    discoverPostgresSource:async(id,input)=>{calls.push(['discover',id,input]);return pgDiscovery;},
  });
  const view=driver.mount(driver.DataSourceManager,{service,onOpenDataset(){}});await view.flush();
  let text=dataText(view.tree);assert.match(text,/数据库/);assert.match(text,/127\.0\.0\.1:56422/);
  const matrix=findDataElement(view.tree,element=>element.type?.name==='DataConnectorCapabilities');assert.ok(matrix);assert.equal(matrix.props.capability.operations.incremental,false);
  dataButton(view.tree,'检查连接').props.onClick();await view.flush();
  assert.deepEqual(calls[0],['check',pgSourceId,{revision:1}]);text=dataText(view.tree);assert.match(text,/数据库连接检查结果/);assert.match(text,/17\.0/);assert.match(text,/只读 是/);
  dataButton(view.tree,'发现结构').props.onClick();await view.flush();
  assert.deepEqual(calls[1],['discover',pgSourceId,{revision:1}]);text=dataText(view.tree);assert.match(text,/数据库结构发现结果/);assert.match(text,/public\.orders/);assert.match(text,/public\.imports/);assert.match(text,/无主键（不能建集）/);
  const creatorButton=findDataElement(view.tree,element=>element.type==='button'&&dataText(element)==='创建数据集'&&element.props.disabled===false);assert.ok(creatorButton);creatorButton.props.onClick();await view.flush();
  const creator=findDataElement(view.tree,element=>element.type?.name==='DataPostgresDatasetCreator');assert.ok(creator);assert.equal(creator.props.source.id,pgSourceId);assert.equal(creator.props.source.check.tables.length,2);view.unmount();
});

test('creating a dataset from a discovered keyed table binds the table, primary key and selected columns',async()=>{
  const created=[];
  const view=driver.mount(driver.DataPostgresDatasetCreator,{service:{createDataset:async input=>{created.push(input);return pgDatasetDetail;}},source:pgSource,canManage:true,onCreated(){},onClose(){}});await view.flush();
  assert.match(dataText(view.tree),/public\.orders/);assert.match(dataText(view.tree),/public\.imports/);
  change(view,'pg-dataset-name','数据库订单');await view.flush();submit(view);await view.flush();
  assert.equal(created.length,1);assert.equal(created[0].name,'数据库订单');assert.equal(created[0].mode,'copy');assert.equal(created[0].sourceId,pgSourceId);
  assert.deepEqual(created[0].postgres,{schema:'public',table:'orders',keyColumns:['id'],pageSize:200});
  assert.deepEqual(created[0].fields.map(field=>field.path),['/id','/amount','/note']);
  assert.match(created[0].requestId,/^[0-9a-f-]{36}$/);view.unmount();
});

test('tables without a primary key are refused with the server reason and never submitted',async()=>{
  let creates=0;const source={...pgSource,check:{...pgCheck,tables:[pgNoKeyTable]}};
  const view=driver.mount(driver.DataPostgresDatasetCreator,{service:{createDataset:async()=>{creates++;return pgDatasetDetail;}},source,canManage:true,onCreated(){},onClose(){}});await view.flush();
  assert.match(dataText(view.tree),/无主键（不能建集）/);assert.match(dataText(view.tree),/无法保证有界分页不漏行/);
  submit(view);await view.flush();assert.match(dataText(view.tree),/来源表没有主键/);assert.equal(creates,0);view.unmount();
});

test('PostgreSQL failures surface the server reason instead of reporting success',async()=>{
  const failures=[
    ['check','数据库目标尚未由运行环境管理员批准。','DATA_POSTGRES_TARGET_NOT_APPROVED'],
    ['check','数据库拒绝了当前凭据。','DATA_POSTGRES_AUTH_REJECTED'],
    ['discover','来源结构超过发现上限，请缩小模式范围。','DATA_POSTGRES_DISCOVERY_LIMIT'],
  ];
  for(const [mode,message,code] of failures){
    const error=Object.assign(new Error(message),{status:422,code});
    const service=postgresManager({postgresSources:async()=>({...pgSourceList,items:[{...pgSource,check:null}]}),checkPostgresSource:async()=>{throw error;},discoverPostgresSource:async()=>{throw error;}});
    const view=driver.mount(driver.DataSourceManager,{service,onOpenDataset(){}});await view.flush();
    dataButton(view.tree,mode==='check'?'检查连接':'发现结构').props.onClick();await view.flush();
    const text=dataText(view.tree);assert.ok(text.includes(message),message);assert.equal(text.includes('检查成功'),false);assert.equal(text.includes('结构发现成功'),false);view.unmount();
  }
});

test('read-only managers cannot create, check or discover PostgreSQL sources',async()=>{
  const service=postgresManager({sources:async()=>({...sourceList,items:[],canManage:false}),postgresSources:async()=>({...pgSourceList,canManage:false,credentials:[]})});
  const view=driver.mount(driver.DataSourceManager,{service,onOpenDataset(){}});await view.flush();
  assert.match(dataText(view.tree),/完整数据读写权限/);
  assert.equal(dataButton(view.tree,'添加业务连接').props.disabled,true);
  assert.equal(dataButton(view.tree,'检查连接').props.disabled,true);
  assert.equal(dataButton(view.tree,'发现结构').props.disabled,true);
  assert.equal(dataButton(view.tree,'创建数据集').props.disabled,true);view.unmount();
});

test('directory assets identify PostgreSQL datasets instead of labelling every dataset HTTP',async()=>{
  const original=dataComponentDriver();
  const detail={...dataDetail,integration:{datasetId:pgDataset.id,sourceId:pgSourceId,sourceName:'业务数据库',mode:'copy',sourceRevision:1,currentRunId:null,lastQueryRunId:null}};
  const page=original.mount(original.DataPage,{service:{list:async()=>dataCatalog,get:async()=>detail,rows:async()=>({assetId:'asset-one',columns:[],rows:[],pagination:{page:1,pageSize:20,total:0,totalPages:1},scope:'original'})},integration:{getDataset:async()=>pgDatasetDetail},openAssetId:'asset-one'});await page.flush();
  const sourceTab=findDataElement(page.tree,element=>element.props.role==='tab'&&dataText(element)==='来源与使用');sourceTab.props.onClick();await page.flush();
  assert.equal(findDataElement(page.tree,element=>element.type?.name==='DataOverview').props.sourceKind,'postgresql');
  assert.equal(findDataElement(page.tree,element=>element.type?.name==='DataProvenanceView').props.sourceKind,'postgresql');
  const historyTab=findDataElement(page.tree,element=>element.props.role==='tab'&&dataText(element)==='更新记录');historyTab.props.onClick();await page.flush();
  const text=dataText(page.tree);assert.match(text,/数据库数据集运行/);assert.equal(text.includes('HTTP 数据集运行'),false);page.unmount();
});

test('PostgreSQL datasets edit through the database dataset form, not the HTTP form',async()=>{
  const view=driver.mount(driver.DataDatasetPanel,{service:{getDataset:async()=>pgDatasetDetail},datasetId:pgDataset.id,onBack(){},onChanged(){}});await view.flush();
  assert.match(dataText(view.tree),/数据库来源/);
  dataButton(view.tree,'编辑数据集').props.onClick();await view.flush();
  assert.ok(findDataElement(view.tree,element=>element.type?.name==='DataPostgresDatasetCreator'));
  assert.equal(findDataElement(view.tree,element=>element.type?.name==='DataDatasetCreator'),null);view.unmount();
});
