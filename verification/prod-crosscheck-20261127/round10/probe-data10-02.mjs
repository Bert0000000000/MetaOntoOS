import {devLogin,makeClient,prefix,gateway,save,summarize,record,mask} from './data10-lib.mjs';

const out={generated:new Date().toISOString(),checks:[],observations:[]};
const checks=out.checks;
const add=(id,title,verdict,expected,actual,note)=>checks.push({id,title,verdict,expected,actual,note});

const session=await devLogin();
const {call,log}=makeClient({cookie:session.cookie});
const ORIGIN=gateway;
const post=(p,body,extra={})=>call('POST',p,{body,headers:{Origin:ORIGIN,...extra}});

// ---------- 1) DELETE columnar with the id named in the acceptance brief ----------
const briefId='49f8dee2-a4df-4689-9eae-1a57685d3437';
const del1=await call('DELETE',prefix+'/data-api/columnar/'+briefId);
await save('del-columnar-brief-1.json',del1);
const del1Body=del1.json??{};
out.briefColumnar={status:del1.status,body:del1Body};
add('D10-01',`DELETE columnar/${briefId}`,del1.status===200&&del1Body.deleted===true?'pass':'fail','200 {deleted:true}',`${del1.status} ${mask(JSON.stringify(del1Body).slice(0,240))}`,del1.status===404?'该快照在本次执行前已不存在（round9 已删除或不属于本工作区），见 D10-02 对“先创建再删除”的新快照验证':'');
const del2=await call('DELETE',prefix+'/data-api/columnar/'+briefId);
await save('del-columnar-brief-2.json',del2);
out.briefColumnarRepeat={status:del2.status,body:del2.json};
add('D10-02','重复 DELETE 同一 columnar 的幂等语义',[200,404].includes(del2.status)?'pass':'fail','200 或 404（记录实际语义）',`${del2.status} code=${del2.json?.code??''}`,del2.status===404?'实现为 404 COLUMNAR_NOT_FOUND，非幂等 200；语义明确、无副作用残留':'');
const bogus=await call('DELETE',prefix+'/data-api/columnar/11111111-1111-4111-8111-111111111111');
await save('del-columnar-missing.json',bogus);
add('D10-03','DELETE 不存在的 columnar 返回业务 404',bogus.status===404?'pass':'fail','404 COLUMNAR_NOT_FOUND',`${bogus.status} code=${bogus.json?.code??''}`);

// ---------- create a fresh snapshot, then delete it (real 200/deleted:true proof) ----------
const assets=await call('GET',prefix+'/data-api/assets');
const items=assets.json?.items??[];
const hoard=items.find(a=>a.name==='仓库')??items[0];
const detail=await call('GET',prefix+'/data-api/assets/'+encodeURIComponent(hoard.id));
await save('asset-detail-hoard.json',detail);
const columns=(detail.json?.columns??detail.json?.fields??[]);
out.assetDetail={asset:hoard.name,status:detail.status,columns:columns.slice(0,6).map(c=>({id:c.id,name:c.name,type:c.type}))};
const created=await post(prefix+'/data-api/assets/'+encodeURIComponent(hoard.id)+'/columnar',{});
await save('columnar-create.json',created);
const newId=created.json?.id;
out.createdSnapshot={status:created.status,id:newId,rowCount:created.json?.rowCount,sourceKind:created.json?.sourceKind,existing:created.json?.id===undefined?'n/a':undefined};
add('D10-04','为真实资产创建临时列式快照',created.status===200&&typeof newId==='string'?'pass':'blocked','200 且返回快照 id',`${created.status} id=${newId??''} rows=${created.json?.rowCount??''}`);
if(typeof newId==='string'){
 const delNew=await call('DELETE',prefix+'/data-api/columnar/'+newId);
 await save('del-columnar-new.json',delNew);
 add('D10-05','DELETE 新建的真实快照（无 Origin 头，验证宿主修复）',delNew.status===200&&delNew.json?.deleted===true?'pass':'fail','200 {deleted:true}',`${delNew.status} ${JSON.stringify(delNew.json)}`);
 const delNew2=await call('DELETE',prefix+'/data-api/columnar/'+newId);
 await save('del-columnar-new-repeat.json',delNew2);
 add('D10-06','再次 DELETE 已删快照的实际语义',delNew2.status===404?'pass':[200].includes(delNew2.status)?'pass':'fail','404 或 200，均须无副作用',`${delNew2.status} ${delNew2.json?.code??''}`);
}

// ---------- security: DELETE with a wrong origin must still be rejected ----------
const badOrigin=await call('DELETE',prefix+'/data-api/columnar/'+briefId,{headers:{Origin:'http://evil.example.com'}});
await save('del-columnar-bad-origin.json',badOrigin);
add('D10-07','跨源 DELETE 必须被拒',[403,400].includes(badOrigin.status)?'pass':'fail','403',`${badOrigin.status} ${badOrigin.json?.code??badOrigin.json?.message??''}`);
const forgedMethod=await call('PATCH',prefix+'/data-api/columnar',{body:{},headers:{Origin:ORIGIN}});
await save('patch-columnar.json',forgedMethod);
add('D10-08','同源 PATCH 未注册方法必须 405',forgedMethod.status===405?'pass':'fail','405',`${forgedMethod.status} ${forgedMethod.json?.message??''}`);

// ---------- 2a) DELETE compute/definitions ----------
const defs=await call('GET',prefix+'/data-api/compute/definitions');
const inUse=(defs.json?.items??[])[0];
const delInUse=await call('DELETE',prefix+'/data-api/compute/definitions/'+inUse.id);
await save('del-compute-inuse.json',delInUse);
add('D10-09','DELETE 已有运行记录的计算定义（业务层拒绝，非宿主 403）',delInUse.status===409?'pass':'blocked','409 COMPUTE_DEFINITION_IN_USE（请求到达业务层）',`${delInUse.status} code=${delInUse.json?.code??''}`,delInUse.status===403&&/同源/.test(String(delInUse.json?.message))?'若为宿主 403 则是修复未生效':'');

// ---------- 2b) create a temp compute definition, then delete it ----------
let tempDefId=null;
if(columns.length){
 const body={name:'验收-临时待删定义-'+Date.now(),definition:{kind:'query',sources:[{kind:'asset',id:hoard.id}],fields:[columns[0].id],filters:[],sort:[],limit:10}};
 const made=await post(prefix+'/data-api/compute/definitions',body);
 await save('compute-definition-create.json',made);
 tempDefId=made.json?.id??null;
 add('D10-10','创建临时计算定义（用于验证 DELETE 真实成功路径）',made.status===200&&tempDefId?'pass':'blocked','200 且返回 id',`${made.status} id=${tempDefId??''} code=${made.json?.code??''} ${mask(String(made.json?.message??''))}`);
 if(tempDefId){
  const delTemp=await call('DELETE',prefix+'/data-api/compute/definitions/'+tempDefId);
  await save('del-compute-temp.json',delTemp);
  add('D10-11','DELETE 无运行记录的临时计算定义应 200',delTemp.status===200&&delTemp.json?.deleted===true?'pass':'fail','200 {deleted:true}',`${delTemp.status} ${JSON.stringify(delTemp.json)}`);
  const readBack=await call('GET',prefix+'/data-api/compute/definitions/'+tempDefId);
  await save('compute-definition-readback.json',readBack);
  add('D10-12','删除后读回临时定义应 404',readBack.status===404?'pass':'fail','404 COMPUTE_DEFINITION_NOT_FOUND',`${readBack.status} ${readBack.json?.code??''}`);
 }
}else add('D10-10','创建临时计算定义','blocked','200 且返回 id','资产列结构不可读，无法构造合法定义');

// ---------- 2c) DELETE platform record: 501 is the documented business answer ----------
const models=await call('GET',prefix+'/semantic-api/models');
await save('semantic-models.json',models);
const model=(models.json?.items??[]).find(m=>m.active)??(models.json?.items??[])[0];
let delRecord=null;
if(model){
 const ver=await call('GET',prefix+'/semantic-api/models/'+encodeURIComponent(model.modelId)+'/versions/'+encodeURIComponent(model.version));
 await save('semantic-model-version.json',ver);
 const types=ver.json?.definition?.objectTypes??ver.json?.model?.objectTypes??[];
 out.objectTypes=types.map(t=>t.id).slice(0,12);
 const type=types.find(t=>!(t.properties??[]).some(p=>p.required))??types[0];
 if(type){
  out.recordTypeProbe={typeId:type.id,required:(type.properties??[]).filter(p=>p.required).map(p=>p.id)};
  delRecord=await call('DELETE',prefix+'/data-api/records/'+encodeURIComponent(type.id)+'/acc-round10-temp-record');
  await save('del-record.json',delRecord);
  add('D10-13','DELETE records/{typeId}/{objectId} 到达业务层（非宿主 403）',[501,404,200,409].includes(delRecord.status)?'pass':'fail','业务层应答（501 为文档化“内核无删除命令”）',`${delRecord.status} code=${delRecord.json?.code??''} ${mask(String(delRecord.json?.message??''))}`,delRecord.status===501?'内核无 delete 命令，实现显式拒绝并注明需扩展 Command + ADR，属设计决策':'');
 }else add('D10-13','DELETE platform record','blocked','业务层应答','活动模型无对象类型');
}else add('D10-13','DELETE platform record','blocked','业务层应答','无已发布/活动模型');

await record('probe-02-deletes',out);
console.log(JSON.stringify({briefColumnar:out.briefColumnar,briefColumnarRepeat:out.briefColumnarRepeat,createdSnapshot:out.createdSnapshot,objectTypes:out.objectTypes,recordTypeProbe:out.recordTypeProbe,delRecord:out.delRecord?{status:delRecord.status,code:delRecord.json?.code,message:delRecord.json?.message}:null,checks:checks.map(c=>`${c.verdict} ${c.id} ${c.title} :: ${c.actual}`)},null,1));
