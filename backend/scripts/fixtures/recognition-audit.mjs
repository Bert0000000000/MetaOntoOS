/** Read-only native-log probe, loaded only by the explicitly isolated live acceptance launcher. */
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {assertRecognitionAcceptanceScope} from '../../../scripts/recognition-acceptance-scope.mjs';
import {readRequestBody,closeIncompleteRequest} from '../../../integrations/dsh-workbench/src/recognition-body.mjs';

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const text=content=>(content??[]).filter(block=>block.type==='text').map(block=>block.text).join('');

export function projectRecognitionAudit(events) {
  const calls=new Map(),attachments=[],models=new Map();
  for(const event of events) {
    if(event.type==='user/message')for(const block of event.data.content??[]) {
      if(block.type==='file'&&block.attachment)attachments.push({eventSeq:event.seq,attachmentId:block.attachment.attachmentId,name:block.attachment.name,bytes:block.attachment.bytes});
    }
    if(event.type==='assistant/message') {
      const message=event.data.message,source=message?.source;
      if(source?.provider&&source?.model)models.set(source.provider+':'+source.model,{provider:source.provider,model:source.model});
      for(const block of message?.content??[])if(block.type==='tool-call'&&block.name.startsWith('ontology_recognition_')) {
        calls.set(block.id,{callId:block.id,name:block.name,requestSeq:event.seq,settled:false});
      }
    }
    if(event.type==='tool/result') {
      const message=event.data.message,call=calls.get(message?.toolCallId);
      if(!call)continue;
      Object.assign(call,{settled:true,resultSeq:event.seq,isError:message.isError===true});
      if(call.isError){call.errorCode=event.data.error?.code;continue;}
      try {
        const value=JSON.parse(text(message.content));
        call.taskId=value.task?.id??(Array.isArray(value.files)?value.id:undefined);
        if(Array.isArray(value.sources))call.sources=value.sources.map(source=>({nativeSessionId:source.nativeSessionId,eventSeq:source.eventSeq,attachmentId:source.attachmentId,platformFileId:source.platformFileId,sha256:source.sha256}));
      }catch{call.resultFormat='non-json';}
    }
  }
  return {attachments,models:[...models.values()],calls:[...calls.values()],endReason:events.findLast(event=>event.type==='turn/end')?.data?.reason?.kind??null};
}

export const inject=['webServer','connection','agents','sessions','sessionQuery','sessionPersistence'];
export async function apply(ctx) {
  const config=JSON.parse(await readFile(process.env.METAONTOOS_API_CONFIG,'utf8'));
  const origin=`http://127.0.0.1:${ctx.webServer.port}`;
  assertRecognitionAcceptanceScope({optIn:process.env.METAONTOOS_ACCEPTANCE_MUTATIONS==='true',workspaceId:config.workspaceId,apiPort:config.port,origin});
  if(process.env.METAONTOOS_RECOGNITION_ACCEPTANCE_MODE!=='live')throw Error('Native recognition audit is isolated-live-only.');
  ctx.effect(()=>ctx.webServer.register({kind:'exact',path:'/metaontoos-recognition-acceptance-audit',handler:async(req,res)=>{
    const finish=(status,value)=>{if(!res.destroyed){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));}closeIncompleteRequest(req,res);};
    const rejection=ctx.connection.requestRejection(req);
    if(rejection!==undefined)return finish(rejection,{code:'UNAUTHORIZED'});
    if(req.method!=='POST'||req.headers.origin!==origin)return finish(403,{code:'SAME_ORIGIN_REQUIRED'});
    try {
      const input=JSON.parse((await readRequestBody(req,2048,AbortSignal.timeout(5000))).toString('utf8'));
      if(!input||Object.keys(input).some(key=>key!=='sessionId')||!/^session-[a-z0-9-]+$/.test(input.sessionId))return finish(422,{code:'INVALID_SESSION'});
      const agent=ctx.agents.get(input.sessionId);
      if(!agent||ctx.sessions.get(input.sessionId)!==agent.session)return finish(404,{code:'SESSION_NOT_LIVE'});
      await agent.whenIdle();
      const log=await ctx.sessionQuery.readSession(input.sessionId);
      if(log.events.length>20000||await ctx.sessions.flush(agent.session)!==true)return finish(503,{code:'SESSION_NOT_DURABLE'});
      const reader=await ctx.sessionPersistence.open(input.sessionId,'read');
      let stored;
      try{stored=await reader.read(0,log.events.length);}finally{await reader.close();}
      const eventHash=digest(log.events),persistedHash=digest(stored.events);
      if(eventHash!==persistedHash)return finish(503,{code:'SESSION_READBACK_MISMATCH'});
      return finish(200,{sessionId:input.sessionId,persisted:true,eventCount:log.events.length,eventHash,...projectRecognitionAudit(log.events)});
    }catch(error){return finish(503,{code:error.code??'AUDIT_UNAVAILABLE'});}
  }}));
}
