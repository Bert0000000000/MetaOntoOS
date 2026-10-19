import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createRecognitionAnalyzer} from '../src/recognition/transport.ts';
import {parseRecognitionFiles} from '../src/recognition/parser.ts';
import {emptyModel} from '../src/ontology/domain.ts';
import {validateRecognitionResult,adoptRecognitionCandidates} from '../src/recognition/domain.ts';
import {ensureFileBindings} from '../src/ontology/file-bindings.ts';
import {captureLocalSources} from '../src/ontology/local-sources.ts';

test('actual Python kernel + private model bridge + platform validation preserves renamed-column mapping',async t=>{
 const parsed=await parseRecognitionFiles([{name:'设备.csv',base64:Buffer.from('设备编号,采集地\n0001,北京\n0002,上海').toString('base64')}],{persistRows:true});
 const file=parsed.files[0];assert.equal(file.status,'parsed');
 const task:any={id:'engine-integration',revision:1,files:parsed.files,selections:[],candidates:[],status:'ready',runs:[],questions:[],targetModelRevision:0};
 const sheet='设备.csv__CSV',snapshot:any={revision:0,model:emptyModel()},stages:string[]=[];
 const server=createServer(async(req,res)=>{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=JSON.parse(Buffer.concat(chunks).toString('utf8')),request=body.engineRequest;
  assert.equal(req.headers['x-metaontoos-account-match'],'owner');assert.equal(req.headers.cookie,'metaontoos_session=owner');
  assert.deepEqual(body.task.files,[],'full records must not travel to the model bridge');stages.push(request.stage);
  if(request.stage==='mapping'&&stages.filter(s=>s==='mapping').length===1){res.writeHead(503,{'Content-Type':'application/json'});res.end(JSON.stringify({code:'INFERENCE_JSON'}));return;}
  let result;
  if(request.stage==='concepts')result={schemaVersion:2,name:'设备模型',classes:[{id:'equipment',name:'设备',description:'采集设备',properties:[{id:'code',name:'设备编号',dataType:'text'},{id:'location',name:'采集地点',dataType:'text'}],identity:['code'],identityStatus:'proposed',identityReason:'业务说明指定设备编号',labelProperty:'code',accepted:false,evidence:[{kind:'source',detail:'设备台账字段',sheet,columns:['设备编号','采集地']}]}],relationships:[],mappings:[],notes:[],semantics:{context:'设备台账',questions:[],definitions:[]}};
  else if(request.stage==='mapping')result={mappings:[{id:'equipment_source',classId:'equipment',sheet,bindings:{code:'设备编号',location:'采集地'},reason:'业务属性映射',accepted:false}]};
  else result={repairs:[]};
  res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({result,execution:{provider:'fixture-provider',model:'fixture-model',runId:'recorded-'+stages.length}}));
 });server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const analyze=createRecognitionAnalyzer({origin:`http://127.0.0.1:${(server.address() as any).port}`,token:'x'.repeat(40)},{cookie:'metaontoos_session=owner',accountId:'owner'});
 const result=await analyze(task,snapshot,new AbortController().signal,'按设备编号识别设备',{input:{rows:[{sheet,row:2,values:{'设备编号':'0001','采集地':'北京'}},{sheet,row:3,values:{'设备编号':'0002','采集地':'上海'}}],headers:{[sheet]:['设备编号','采集地']},context:'按设备编号识别设备',questions:[],existingTypes:[]},sources:[{sheet,fileId:file.id,originalSheet:'CSV'}]});
 assert.deepEqual(stages.slice(0,2),['concepts','mapping']);assert.equal(result.execution.provider,'fixture-provider');assert.equal(stages.filter(s=>s==='mapping').length,2,'retry only the malformed mapping stage');
 validateRecognitionResult(task,result,snapshot.model);task.candidates=result.candidates;
 const adopted=adoptRecognitionCandidates(task,{requestId:'adopt-engine',revision:1,modelRevision:0,selections:result.candidates.map(c=>({candidateId:c.id}))},snapshot.model);
 const model=ensureFileBindings(adopted.model,captureLocalSources(task,adopted.adopted,new Date().toISOString()));
 const object=model.working.objects[0],location=object.properties.find(p=>p.name==='采集地点')!;
 assert.ok(location);assert.ok(model.working.bindings.some((b:any)=>b.mappings.some((m:any)=>m.propertyId===location.id&&m.sourceField==='采集地')));
 assert.deepEqual((object.discovery as any).identityStatus,'proposed');assert.equal(snapshot.model.working.objects.length,0);
});
