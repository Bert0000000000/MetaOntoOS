import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createDshInference,createInferenceHandler,inferencePath,boundedJson,failure,hash,send} from './recognition-inference.mjs';
import {createBindings,registerRecognitionTools} from './recognition-native.mjs';
import {sessionCookieHeader} from './ontology-api-host.mjs';
import {onRecognitionRevocation} from './recognition-revocation.mjs';
import {contextRoot} from './context-root.mjs';
import {bindingFailure} from './recognition-binding-state.mjs';
export const bindingPath='/metaontoos-platform/recognition-session';
export function createBindingHandler({bindings,authorize,origin,accountMode}){return async(req,res)=>{
 if(req.url!==bindingPath)return send(res,404,{code:'NOT_FOUND'});if(req.method!=='POST')return send(res,405,{code:'METHOD_NOT_ALLOWED'});
 // Native transport admission is independent of the browser account grant.
 const rejection=authorize(req);if(rejection!==undefined)return send(res,rejection,bindingFailure(rejection,'BINDING_UNAVAILABLE'));
 if(req.headers.origin!==origin)return send(res,403,{code:'SAME_ORIGIN_REQUIRED'});
 if(req.headers.authorization||Object.keys(req.headers).some(key=>/^x-(workspace|user|operator|principal|tenant|role)/i.test(key)))return send(res,400,{code:'CALLER_IDENTITY_FORBIDDEN'});
 if(String(req.headers['content-type']).split(';')[0]!=='application/json')return send(res,415,{code:'JSON_REQUIRED'});
 try{const body=await boundedJson(req,2048);if(!body||Object.keys(body).some(k=>k!=='sessionId')||typeof body.sessionId!=='string'||!body.sessionId||body.sessionId.length>256||/[\x00-\x1f]/.test(body.sessionId))throw failure('INVALID_SESSION',undefined,422);const cookie=sessionCookieHeader(req);if(accountMode&&!cookie)throw failure('BINDING_REQUIRED',undefined,401);send(res,200,await bindings.bind(body.sessionId,cookie));}catch(error){const status=Number.isInteger(error.status)&&error.status>=400&&error.status<=599?error.status:503;send(res,status,bindingFailure(status,error.code));}
};}
export async function registerRecognitionHost(ctx,{packageRoot,config,publicOrigin,verifyBinding,inferenceToken,inferenceAuthorize,receiptRoot}){
 if(!config)return;
 const services=['skills','tools','agents','sessions','sessionQuery','attachments'];
 if(services.some(name=>!ctx.get(name)))throw failure('RECOGNITION_RUNTIME_UNAVAILABLE');
 const content=await readFile(resolve(packageRoot,'skills/ontology-recognition/SKILL.md'),'utf8');const skill={content,version:hash(content)};
 ctx.effect(()=>ctx.skills.register({name:'ontology-recognition',description:'Recognize reviewable ontology candidates from current conversation documents; exact-session attachment and account checks.',source:'bundled',provider:'metaontoos-recognition-v1',content,metadata:{version:skill.version},invocation:{modelInvocable:true,userInvocable:true}}));
 const bindings=createBindings(ctx,config,verifyBinding?{verify:verifyBinding}:undefined),origin=publicOrigin??`http://127.0.0.1:${ctx.webServer.port}`;
 ctx.effect(()=>onRecognitionRevocation(contextRoot(ctx),cookie=>bindings.revoke(cookie)));
 ctx.on('agent/disposed',({agent})=>bindings.disposeAgent(agent));ctx.on('session/disposed',session=>bindings.disposeSession(session));
 ctx.effect(()=>()=>bindings.revoke());
 ctx.effect(()=>ctx.webServer.register({kind:'exact',path:bindingPath,handler:createBindingHandler({bindings,authorize:req=>ctx.connection.requestRejection(req),origin,accountMode:config.authMode==='account'})}));
 registerRecognitionTools(ctx,{config,origin,bindings});
 const token=inferenceToken??process.env.METAONTOOS_RECOGNITION_TOKEN;
 if(token){const expectedOrigin=publicOrigin??process.env.METAONTOOS_RECOGNITION_ORIGIN;if(expectedOrigin!==origin||token===config.token)throw failure('INFERENCE_CONFIG');const require=createRequire(resolve(packageRoot,'.local/package.json'));const {createUserMessage}=await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-llm')).href);const infer=await createDshInference(ctx,{packageRoot,receiptRoot:receiptRoot??resolve(packageRoot,process.env.METAONTOOS_PLATFORM_DIR||'.local/platform','recognition-receipts'),createUserMessage,skill});ctx.effect(()=>ctx.webServer.register({kind:'exact',path:inferencePath,handler:createInferenceHandler({token,infer,authorize:inferenceAuthorize})}));}
 return {bindings,skillVersion:skill.version};
}
