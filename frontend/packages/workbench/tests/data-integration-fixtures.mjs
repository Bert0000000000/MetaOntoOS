export const sourceId='11111111-1111-4111-8111-111111111111';
export const requestId='22222222-2222-4222-8222-222222222222';
export const runId='33333333-3333-4333-8333-333333333333';
export const datasetId='a'.repeat(64);
export const httpConfig={url:'https://data.example.test/records',method:'GET',query:{},body:null,auth:{kind:'none'},recordsPath:'/items',keyPath:'/id',pagination:{kind:'none'}};
export const fields=[{name:'编号',path:'/id'},{name:'金额',path:'/payment/amount'}];
export const httpSource={id:sourceId,name:'业务接口',description:'订单查询',status:'active',config:httpConfig,revision:1,createdAt:'2026-10-20T01:00:00Z',updatedAt:'2026-10-20T01:00:00Z',check:{revision:1,credentialVersion:null,checkedAt:'2026-10-20T01:01:00Z',fields,sampleCount:1}};
export const sourceList={items:[httpSource],canManage:true,credentials:[{id:'shared-data-key',name:'数据只读凭据',version:2}],allowedOrigins:['https://data.example.test']};
export const sourceOperation={id:'op_query',name:'查询库存',method:'GET',path:'/inventory',input:{sku:{type:'string',required:true},verbose:{type:'boolean',required:false}},idempotency:'requestId',maxResponseBytes:4096};
export const operationSource={...httpSource,operations:[sourceOperation],operationSummary:{operations:1,receipts:1,unknownReceipts:0,lastReceiptAt:'2026-11-05T02:00:00Z',receiptsEvicted:0}};
export const operationReceipt={operationId:'op_query',requestId,inputDigest:'b'.repeat(64),status:'succeeded',code:'DATA_OPERATION_SUCCEEDED',message:'操作已成功返回。',statusCode:200,responseBytes:11,responseDigest:'a'.repeat(64),responseTruncated:false,previewType:'json',preview:'{"ok":true}',idempotencyHeader:true,startedAt:'2026-11-05T01:59:59Z',finishedAt:'2026-11-05T02:00:00Z',sourceRevision:1};
export const operationReceiptList={operationId:'op_query',items:[operationReceipt],page:1,pageSize:10,total:1,evicted:0};
export const operationUnknownReceipt={...operationReceipt,status:'unknown',code:'OPERATION_IN_FLIGHT',message:'操作调用已登记，结果尚未确认。',statusCode:null,responseBytes:0,responseDigest:'c'.repeat(64),previewType:'empty',preview:''};
export const operationInvokeResult={receipt:operationReceipt,replayed:false,sourceRevision:2,evicted:false};
export const operationReconcileResult={receipt:operationUnknownReceipt,reconciled:false,reason:'UPSTREAM_RECONCILE_UNAVAILABLE',message:'当前操作没有可用的上游核对声明，未重试写操作；回执保持未知，请通过上游系统按 requestId 核对。'};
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

export const qualityRuleVersion='a'.repeat(64);
export const qualityRule={id:'rule_missing1',name:'金额必填',type:'missing',columnIds:['/payment/amount'],severity:'error',enabled:true,params:{}};
export const qualityRuleWarning={id:'rule_range1',name:'金额范围',type:'range',columnIds:['/payment/amount'],severity:'warning',enabled:true,params:{kind:'number',min:0,max:100}};
export const qualityRules=[qualityRule,qualityRuleWarning];
export const qualitySummary={status:'failed',evaluatedAt:'2026-11-05T00:00:00Z',runId,structureVersion:1,ruleVersion:qualityRuleVersion,ruleCount:2,issueCount:3,truncated:false,failedRules:1,stale:false};
export const qualityIssues=[{row:2,columnIds:['/payment/amount'],message:'必填列为空。'},{row:4,columnIds:['/payment/amount'],message:'必填列为空。'}];
export const qualityCheckResult={status:'failed',evaluatedAt:'2026-11-05T00:00:00Z',runId,scope:'all-committed-rows',rowCount:4,structureVersion:1,ruleVersion:qualityRuleVersion,ruleCount:2,issueCount:3,truncated:false,rules:[{ruleId:'rule_missing1',status:'failed',checked:4,issueCount:2,issues:qualityIssues},{ruleId:'rule_range1',status:'warning',checked:4,issueCount:1,issues:[{row:3,columnIds:['/payment/amount'],message:'值超出允许的数字范围。'}]}],comparison:{resolved:1,remains:2,new:0,partial:false},datasetRevision:1};
export const qualityDataset={...dataset,contract:datasetContract,contractCheck,qualityRules,qualityPolicy:'warn',qualityCheck:qualitySummary};
export const qualityDatasetDetail={...datasetDetail,dataset:qualityDataset};
export const unassessedQualityDataset={...dataset,contract:datasetContract,contractCheck,qualityRules,qualityPolicy:'warn'};
export const unassessedQualityDetail={...datasetDetail,dataset:unassessedQualityDataset};
export const truncatedQualityCheck={...qualityCheckResult,issueCount:150,truncated:true,rules:[{ruleId:'rule_missing1',status:'failed',checked:200,issueCount:150,issues:Array.from({length:100},(_,index)=>({row:index+1,columnIds:['/payment/amount'],message:'必填列为空。'}))}]};

export const sloConfig={freshness:{maxAgeMinutes:60},volume:{minRowsPerRun:2,maxDropPercent:50},schema:{maxBreakingChanges:0},quality:{maxIssueCount:0}};
export const sloConfigVersion='b'.repeat(64);
export const sloChecks=[
  {kind:'freshness',status:'pass',code:'WITHIN_MAX_AGE',reason:'最近成功运行距今 10 分钟，未超过上限 60 分钟。',runId,observed:10,threshold:60},
  {kind:'volume',status:'fail',code:'ROW_COUNT_BELOW_MIN',reason:'最近成功运行 1 行，低于下限 2 行。',runId,observed:1,threshold:2},
  {kind:'schema',status:'pass',code:'WITHIN_SCHEMA_BOUNDS',reason:'最近一次运行的契约比较发现 0 项破坏性变更（上限 0）。',runId,observed:0,threshold:0},
  {kind:'quality',status:'unknown',code:'QUALITY_NOT_EVALUATED',reason:'尚无质量评估，不能视为通过。'},
];
export const sloEvaluation={evaluatedAt:'2026-11-05T01:00:00Z',overall:'fail',checks:sloChecks,configVersion:sloConfigVersion,comparison:{newFailures:['volume'],resolved:[]}};
export const sloEvaluationResult={...sloEvaluation,datasetRevision:1};
export const sloPreviousEvaluation={evaluatedAt:'2026-11-05T00:00:00Z',overall:'unknown',configVersion:sloConfigVersion,checks:[{kind:'freshness',status:'unknown',code:'NO_SUCCESSFUL_RUN',reason:'尚无成功运行，无法判断数据新鲜度。'}]};
export const sloEvaluationList={latest:sloEvaluationResult,history:[sloPreviousEvaluation,sloEvaluation]};
export const sloDataset={...dataset,slo:sloConfig,sloEvaluation:{overall:'fail',evaluatedAt:sloEvaluation.evaluatedAt,stale:false}};
export const sloDatasetDetail={...datasetDetail,dataset:sloDataset};

export const partitionDatasetId='d'.repeat(64);
export const partitionRunId='55555555-5555-4555-8555-555555555555';
export const emptyPartitionRunId='66666666-6666-4666-8666-666666666666';
export const partitionBackfillId='77777777-7777-4777-8777-777777777777';
export const queuedBackfillId='88888888-8888-4888-8888-888888888888';
export const failedBackfillId='99999999-9999-4999-8999-999999999999';
export const partitionFields=[{name:'day',path:'/day'},{name:'id',path:'/id'},{name:'amount',path:'/amount'}];
export const partitionDataset={...pgDataset,id:partitionDatasetId,name:'按日分区订单',fields:partitionFields,partitioning:{columnId:'column-1',unit:'day'},postgres:{schema:'public',table:'orders',keyColumns:['id'],pageSize:200}};
export const partitionRun={...run,id:partitionRunId,datasetId:partitionDatasetId,kind:'sync',status:'succeeded',complete:true,rowCount:2,pageCount:1,partitionKey:'2026-11-04',finishedAt:'2026-11-05T00:00:00Z'};
export const partitionDatasetDetail={dataset:{...partitionDataset,currentRunId:partitionRunId},source:pgSource,columns:[{id:'column-1',column:1,name:'day',types:{}},{id:'column-2',column:2,name:'id',types:{}},{id:'column-3',column:3,name:'amount',types:{}}],runs:[partitionRun],canManage:true};
export const partitionItem={key:'2026-11-04',runId:partitionRunId,rowCount:2,completedAt:'2026-11-05T00:00:00Z',status:'succeeded',latestRunId:partitionRunId,emptyPartition:false,updatedAt:'2026-11-05T00:00:00Z'};
export const emptyPartitionItem={key:'2026-11-05',runId:emptyPartitionRunId,rowCount:0,completedAt:'2026-11-05T00:00:00Z',status:'succeeded',latestRunId:emptyPartitionRunId,emptyPartition:true,updatedAt:'2026-11-05T00:00:00Z'};
export const partitionList={items:[emptyPartitionItem,partitionItem],page:1,pageSize:20,total:2,partitioning:{columnId:'column-1',unit:'day'}};
export const partitionBackfill={id:partitionBackfillId,datasetId:partitionDatasetId,requestId:'aaaa1111-2222-4333-8444-555566667777',unit:'day',startDate:'2026-11-04',endDate:'2026-11-06',state:'succeeded',plan:['2026-11-05','2026-11-04'],summary:[{key:'2026-11-05',status:'succeeded',attempt:0,runId:emptyPartitionRunId,rowCount:0,errorCode:null},{key:'2026-11-04',status:'succeeded',attempt:0,runId:partitionRunId,rowCount:2,errorCode:null}],createdBy:'operator',createdAt:'2026-11-05T00:01:00Z',updatedAt:'2026-11-05T00:03:00Z',counts:{queued:0,running:0,succeeded:2,failed:0,cancelled:0}};
export const failedBackfill={...partitionBackfill,id:failedBackfillId,state:'failed',summary:[{key:'2026-11-05',status:'failed',attempt:0,runId:null,rowCount:null,errorCode:'DATA_RUN_FAILED'},{key:'2026-11-04',status:'succeeded',attempt:0,runId:partitionRunId,rowCount:2,errorCode:null}],counts:{queued:0,running:0,succeeded:1,failed:1,cancelled:0}};
export const queuedBackfill={...partitionBackfill,id:queuedBackfillId,state:'queued',summary:[{key:'2026-11-05',status:'queued',attempt:0,runId:null,rowCount:null,errorCode:null},{key:'2026-11-04',status:'queued',attempt:0,runId:null,rowCount:null,errorCode:null}],counts:{queued:2,running:0,succeeded:0,failed:0,cancelled:0}};
export const backfillList={items:[failedBackfill],page:1,pageSize:10,total:1};
