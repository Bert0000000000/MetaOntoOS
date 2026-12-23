import assert from 'node:assert/strict';
import {openCenter} from './browser-support.mjs';
import {randomUUID,createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

async function eventually(read,predicate,label,timeout=150000) {
  const until=Date.now()+timeout;
  while(Date.now()<until){const value=await read();if(predicate(value))return value;await delay(300);}
  throw Error(label);
}

/** Actual official composer attachment -> actual model/tools -> human review -> fresh API readback. */
export async function verifyNativeRecognition({page,runtime,api,check,shot,report}) {
  const suffix=randomUUID().slice(0,8),name='work-orders-'+suffix+'.csv';
  const bytes=Buffer.from('工单编号,工单标题\nWO-1,压缩机巡检\nWO-2,水泵维护\n');
  const sha256=createHash('sha256').update(bytes).digest('hex');
  const before=await api('/recognition/tasks');assert.equal(before.status,200);
  const previous=new Set(before.body.map(task=>task.id)),bindings=[];
  const bindingResponse=response=>{
    if(new URL(response.url()).pathname==='/metaontoos-platform/recognition-session')bindings.push({sessionId:response.request().postDataJSON()?.sessionId,status:response.status()});
  };
  page.on('response',bindingResponse);
  let nativeSessionId,task,audit;
  try {
    await check('official native session binds verified context and accepts its own CSV attachment',async()=>{
      const created=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/session/create'&&response.request().method()==='POST');
      await page.getByRole('button',{name:'新建会话',exact:true}).first().click();
      const response=await created,envelope=await response.json();assert.equal(response.status(),200);assert.equal(envelope.result?.ok,true);
      nativeSessionId=envelope.result.value.sessionId;assert.match(nativeSessionId,/^session-[a-z0-9-]+$/);
      await eventually(async()=>bindings,values=>values.some(value=>value.sessionId===nativeSessionId&&value.status===200),'Exact native session was not automatically bound.',15000);
      await openCenter(page,'ONTO');await page.getByRole('button',{name:'既有建模'}).first().click();await page.getByTestId('ontology-frontend').waitFor();
      const dock=page.getByTestId('metaontoos-chat-dock');await dock.waitFor();
      if(await dock.getAttribute('data-presentation')==='compact')await page.getByRole('button',{name:'展开对话',exact:true}).click();
      const editor=page.locator(`[data-conversation-session="${nativeSessionId}"] [contenteditable="true"]`);await editor.waitFor();
      await dock.locator('input[type=file]').first().setInputFiles({name,mimeType:'text/csv',buffer:bytes});
      await dock.getByText(name,{exact:true}).first().waitFor();
      await editor.fill('请使用ontology-recognition技能，只使用当前Agent，不要委派。读取我在当前会话上传的'+name+'，使用ontology_recognition_list_attachments、ontology_recognition_create_task导入并解析附件，再调用ontology_recognition_analyze_task进行真实模型识别。识别要求：只识别一个工单对象，业务编码使用work_order_'+suffix+'，新对象与属性ID必须不同于现有本体；所有属性用string和source，不要关系、枚举或语义引用，每条候选附精确文件原文依据。不要采纳或发布。完成后返回标题为“审核工单候选”的Markdown链接，地址必须原样使用工具返回的完整reviewLink；不要自行构造相对或hash链接。');
      await editor.press('Enter');await shot('native-attachment-sent.png');
    });
    await check('native Agent imports canonical attachment and actual configured analyzer persists candidates',async()=>{
      task=await eventually(async()=>{
        const listed=await api('/recognition/tasks');assert.equal(listed.status,200);
        const item=listed.body.find(value=>!previous.has(value.id)&&value.entry==='conversation');
        if(!item)return null;
        const detail=await api('/recognition/tasks/'+item.id);assert.equal(detail.status,200);
        if(['failed','parse-failed','cancelled','interrupted'].includes(detail.body.status))throw Error('Native recognition settled as '+detail.body.status+': '+(detail.body.error?.code??''));
        return detail.body;
      },value=>value?.status==='ready','Native attached-file recognition did not produce persisted candidates.');
      assert.equal(task.files[0].name,name);assert.equal(task.files[0].sha256,sha256);assert.ok(task.candidates.length);
      const run=task.runs.findLast(run=>run.status==='succeeded');assert.equal(run.provenance,'server-analyzer');
      assert.equal(run.result.execution.provider,'deepseek-official');assert.ok(run.result.execution.model);assert.ok(run.result.execution.skillVersion);
      audit=await page.evaluate(async sessionId=>{const response=await fetch('/metaontoos-recognition-acceptance-audit',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId})});return {status:response.status,body:await response.json()};},nativeSessionId);
      assert.equal(audit.status,200,JSON.stringify(audit.body));audit=audit.body;
      assert.equal(audit.persisted,true);assert.equal(audit.endReason,'completed');
      const create=audit.calls.find(call=>call.name==='ontology_recognition_create_task'&&call.taskId===task.id&&!call.isError);
      assert.ok(create,'Native create tool result must correlate to the actual task.');
      const source=create.sources.find(source=>source.platformFileId===task.files[0].id);
      assert.equal(source.nativeSessionId,nativeSessionId);assert.equal(source.sha256,sha256);
      assert.ok(audit.attachments.some(ref=>ref.attachmentId===source.attachmentId&&ref.name===name));
      assert.ok(audit.calls.some(call=>call.name==='ontology_recognition_analyze_task'&&call.taskId===task.id&&!call.isError));
      report.native={taskId:task.id,nativeSessionId,objectId:null,sha256,modelExecution:run.result.execution,audit};
      await shot('native-candidates-ready.png');
    });
    await check('Agent review link opens the shared review UI; edited selection adopts only as draft',async()=>{
      const link=page.locator('a[href="'+runtime.origin+'/#ontology-recognition='+task.id+'"]').last();await link.waitFor();
      const reviewUrl=new URL(await link.getAttribute('href'));assert.equal(reviewUrl.origin,runtime.origin);assert.equal(reviewUrl.pathname,'/workbench');assert.equal(reviewUrl.search,'');assert.equal(reviewUrl.hash,'#ontology-recognition='+task.id);
      report.native.reviewControl={tag:'A',hash:reviewUrl.hash};
      await link.click();
      const dialog=page.getByTestId('ontology-recognition');await dialog.waitFor();
      const candidate=task.candidates.find(candidate=>candidate.kind==='object');assert.ok(candidate);
      const card=dialog.locator(`[data-candidate-id="${candidate.id}"]`),edited='人工审核工单 '+suffix;
      await card.getByRole('button',{name:/^编辑候选 /}).click();await card.getByLabel('候选名称',{exact:true}).fill(edited);await card.getByRole('checkbox').first().check();
      const response=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/'+task.id+'/adopt'));
      const beforeCommit=await api('/model');const confirmation=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/'+task.id+'/draft')&&r.request().postDataJSON()?.step===4);await dialog.getByRole('button',{name:'确认审核，下一步',exact:true}).click();assert.equal((await confirmation).status(),200);assert.equal((await api('/model')).body.revision,beforeCommit.body.revision);await dialog.getByRole('button',{name:/^确认入库/}).click();assert.equal((await response).status(),200);
      await card.getByText('已采纳',{exact:true}).waitFor();
      const saved=await api('/model');assert.equal(saved.status,200);
      assert.equal(saved.body.model.working.objects.find(object=>object.id===candidate.definition.id)?.name,edited);
      assert.equal(saved.body.model.releases.some(release=>release.objectId===candidate.definition.id),false);
      report.native.objectId=candidate.definition.id;await shot('native-reviewed-adoption.png');
      await page.reload();await page.waitForLoadState('networkidle');
      const fresh=await api('/model');assert.equal(fresh.status,200);assert.equal(fresh.body.model.working.objects.find(object=>object.id===candidate.definition.id)?.name,edited);
    });
  }finally{page.off('response',bindingResponse);}
  return report.native;
}
