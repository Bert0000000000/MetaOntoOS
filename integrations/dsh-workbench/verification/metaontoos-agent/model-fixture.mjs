import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';

/** Controlled responses drive the actual native tool protocol; no external model receives data. */
export async function startAgentModelFixture(key){
 const requests=[];
 const server=createServer(async(req,res)=>{
  try{
   if(req.headers.authorization!=='Bearer '+key){res.writeHead(401);res.end();return;}
   if(req.method!=='POST'||req.url!=='/v1/chat/completions'){res.writeHead(404);res.end();return;}
   const parts=[];let length=0;for await(const part of req){length+=part.length;if(length>2*1024*1024)throw Error('limit');parts.push(part);}const body=JSON.parse(Buffer.concat(parts)),messages=body.messages??[];
   const text=message=>typeof message.content==='string'?message.content:JSON.stringify(message.content??'');
   const marked=messages.findLastIndex(message=>message.role==='user'&&text(message).startsWith('METAONTOOS_AGENT_ACCEPTANCE:'));
   const prompt=marked<0?'':text(messages[marked]),chart=prompt.includes(':pie')?'pie':prompt.includes(':line')?'line':'bar';
   const completed=marked>=0&&messages.slice(marked+1).some(message=>message.role==='tool');
   const system=messages.filter(message=>message.role==='system').map(text).join('\n');
   requests.push({kind:marked<0?'auxiliary':completed?'after-tool':'request-tool',chart,personaReceived:system.includes('企业本体分析与决策助手'),skillReceived:system.includes('返回的 revision、读取时间和对象 ID 是来源依据'),toolOffered:(body.tools??[]).some(tool=>tool.function?.name==='metaontoos_ontology_chart')});
   const id='chatcmpl-'+randomUUID(),model=body.model,created=Math.floor(Date.now()/1000),answer=marked<0?'MetaOntoOS 本体分析':completed?'已读取当前本体草稿。订单有 2 项属性，客户有 1 项属性；图表是本体建模统计，可点击对象查看当前详情。':'正在读取获授权的本体草稿。';
   const calls=marked>=0&&!completed?[{index:0,id:'call_'+randomUUID().replaceAll('-',''),type:'function',function:{name:'metaontoos_ontology_chart',arguments:JSON.stringify({chart,metric:'properties'})}}]:null;
   if(!body.stream){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id,object:'chat.completion',created,model,choices:[{index:0,message:{role:'assistant',content:answer},finish_reason:'stop'}],usage:{prompt_tokens:50,completion_tokens:20,total_tokens:70}}));return;}
   res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'});
   const chunk=(delta,finish_reason=null)=>'data: '+JSON.stringify({id,object:'chat.completion.chunk',created,model,choices:[{index:0,delta,finish_reason}]})+'\n\n';
   res.write(chunk({role:'assistant',content:''}));res.write(chunk(calls?{tool_calls:calls}:{content:answer}));res.write(chunk({},calls?'tool_calls':'stop'));res.end('data: [DONE]\n\n');
  }catch{if(!res.headersSent)res.writeHead(400);res.end();}
 });
 await new Promise((done,reject)=>{server.once('error',reject);server.listen(0,'0.0.0.0',done);});
 return {baseURL:`http://host.docker.internal:${server.address().port}/v1`,requests,async close(){server.closeAllConnections();await new Promise(done=>server.close(done));}};
}
