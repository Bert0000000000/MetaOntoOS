export const sourceId='11111111-1111-4111-8111-111111111111';
export const requestId='22222222-2222-4222-8222-222222222222';
export const runId='33333333-3333-4333-8333-333333333333';
export const datasetId='a'.repeat(64);
export const httpConfig={url:'https://data.example.test/records',method:'GET',query:{},body:null,auth:{kind:'none'},recordsPath:'/items',keyPath:'/id',pagination:{kind:'none'}};
export const fields=[{name:'编号',path:'/id'},{name:'金额',path:'/payment/amount'}];
export const httpSource={id:sourceId,name:'业务接口',description:'订单查询',status:'active',config:httpConfig,revision:1,createdAt:'2026-10-20T01:00:00Z',updatedAt:'2026-10-20T01:00:00Z',check:{revision:1,credentialVersion:null,checkedAt:'2026-10-20T01:01:00Z',fields,sampleCount:1}};
export const sourceList={items:[httpSource],canManage:true,credentials:[{id:'shared-data-key',name:'数据只读凭据',version:2}],allowedOrigins:['https://data.example.test']};
export const dataset={id:datasetId,revision:0,name:'接口订单',description:'订单数据',sourceId,sourceRevision:1,sourceName:'业务接口',mode:'live',fields,status:'active',createdAt:'2026-10-20T01:00:00Z',updatedAt:'2026-10-20T01:00:00Z',currentRunId:null,lastQueryRunId:null};
export const columns=[{id:'id',column:1,name:'编号',types:{string:1}},{id:'amount',column:2,name:'金额',types:{number:1}}];
export const datasetDetail={dataset,source:httpSource,columns,runs:[],canManage:true};
export const contractColumns=[{id:'/id',name:'编号',type:'unknown',nullable:true,unique:false},{id:'/payment/amount',name:'金额',type:'unknown',nullable:true,unique:false}];
export const datasetContract={version:1,createdAt:'2026-10-20T01:00:00Z',compatPolicy:'strict',columns:contractColumns,primaryKey:[]};
export const contractCheck={result:'UNCHANGED',changes:[],checkedAt:'2026-10-20T01:00:00Z',contractVersion:1,policy:'strict',source:'create'};
export const contractChange={kind:'column-removed',severity:'BREAKING',column:'备注',message:'删除列 备注',noted:false};
export const contractDataset={...dataset,contract:{...datasetContract,version:3,compatPolicy:'additive'},contractCheck:{...contractCheck,result:'COMPATIBLE',contractVersion:3,policy:'additive',source:'save',changes:[{kind:'column-added',severity:'COMPATIBLE',column:'备注',message:'新增可空列 备注（additive 策略：自动纳入）',noted:false}]}};
export const contractDatasetDetail={...datasetDetail,dataset:contractDataset,contractHistory:[{...datasetContract,version:1},{...datasetContract,version:2,compatPolicy:'additive'}]};
export const run={id:runId,datasetId,requestId,revision:0,kind:'query',status:'pending',attempt:1,sourceRevision:1,datasetRevision:0,credentialVersion:null,startedAt:'2026-10-20T01:02:00Z',finishedAt:null,pageCount:0,rowCount:0,complete:false,error:null,canResume:false};
export const inspection={...httpSource.check,sourceId,columns,rows:[{row:1,values:['A1','0']}]};

export const pgSourceId='44444444-4444-4444-8444-444444444444';
export const postgresCapabilities={type:'postgresql',version:1,operations:{spec:true,check:true,discover:true,read:true,incremental:false,delete:false,upsert:false,write:false},pagination:'keyset',limits:{maxPages:20,maxRows:2000,pageSizeMax:500,maxKeyColumns:8}};
export const pgConfig={host:'127.0.0.1',port:56422,database:'postgres',schema:'public',user:'reader',auth:{kind:'password',credentialRef:'pg-key'},tls:{mode:'disable'}};
export const pgColumns=[
  {name:'id',dataType:'bigint',udtName:'int8',nullable:false,ordinal:1,primaryKey:true,comparable:true},
  {name:'amount',dataType:'numeric',udtName:'numeric',nullable:true,ordinal:2,primaryKey:false,comparable:true},
  {name:'note',dataType:'text',udtName:'text',nullable:true,ordinal:3,primaryKey:false,comparable:true},
];
export const pgTable={schema:'public',name:'orders',columns:pgColumns,primaryKey:['id']};
export const pgNoKeyTable={schema:'public',name:'imports',columns:pgColumns.map(column=>({...column,primaryKey:false})),primaryKey:[]};
export const pgCheck={revision:1,credentialVersion:2,checkedAt:'2026-10-21T01:01:00Z',fields:[],sampleCount:0,connector:'postgresql',serverVersion:'17.0',readOnly:true,canRead:true,tables:[pgTable,pgNoKeyTable],capabilities:postgresCapabilities};
export const pgSource={id:pgSourceId,name:'业务数据库',description:'订单只读副本',status:'active',connector:{type:'postgresql',version:1},config:pgConfig,revision:1,createdAt:'2026-10-21T01:00:00Z',updatedAt:'2026-10-21T01:00:00Z',check:pgCheck,capabilities:postgresCapabilities};
export const pgSourceList={items:[pgSource],canManage:true,credentials:[{id:'pg-key',name:'数据库只读凭据',version:2}],allowedTargets:[{host:'127.0.0.1',port:56422}]};
export const pgInspection={...pgCheck,sourceId:pgSourceId,columns:[],rows:[]};
export const pgDiscovery={sourceId:pgSourceId,revision:1,credentialVersion:2,checkedAt:'2026-10-21T01:02:00Z',serverVersion:'17.0',readOnly:true,canRead:true,tables:[pgTable,pgNoKeyTable],capabilities:postgresCapabilities};
export const pgFields=[{name:'id',path:'/id'},{name:'amount',path:'/amount'}];
export const pgDataset={...dataset,id:'c'.repeat(64),name:'数据库订单',sourceId:pgSourceId,sourceName:pgSource.name,mode:'copy',fields:pgFields,postgres:{schema:'public',table:'orders',keyColumns:['id'],pageSize:200}};
export const pgDatasetDetail={dataset:pgDataset,source:pgSource,columns:[{id:'id',column:1,name:'id',types:{}},{id:'amount',column:2,name:'amount',types:{}}],runs:[],canManage:true};
export const connectors={items:[{type:'file',version:1,operations:{spec:true,check:false,discover:true,read:true,incremental:false,delete:false,upsert:false,write:false},pagination:'none',limits:{maxFiles:4}},postgresCapabilities]};
