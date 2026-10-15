/** Independent public, read-only persistence consumer for one technical session in its owner container. */
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
let ctx,reader,stage='session-id';
try{
 const id=process.argv[1];if(!/^ontology-recognition-[a-f0-9-]+$/.test(id??''))throw Error();
 const require=createRequire('/opt/dsh/package.json'),load=async name=>import(pathToFileURL(require.resolve(name)).href);
 stage='public-persistence';const {Context}=await load('@deepseek-ai/cordis'),{default:JsonlSessionPersistence}=await load('@deepseek-ai/dsh-session-persistence-jsonl');
 ctx=new Context();await ctx.plugin(JsonlSessionPersistence,{root:'/home/dsh/.dsh/sessions'});
 stage='durable-readback';reader=await ctx.sessionPersistence.open(id,'read');const stored=await reader.read(0,1000000),events=stored.events;
 const final=events.findLast(event=>event.type==='assistant/message')?.data.message,end=events.findLast(event=>event.type==='turn/end'),answer=final?.content?.filter(block=>block.type==='text').map(block=>block.text).join('');
 if(typeof answer!=='string')throw Error();const hash=value=>createHash('sha256').update(value).digest('hex');
 process.stdout.write(JSON.stringify({eventCount:events.length,terminalHash:hash(JSON.stringify(events)),answerSha256:hash(answer),provider:final.source?.provider,model:final.source?.model,turn:end?.data.turn,terminalKind:end?.data.reason?.kind,skillLoaderRecorded:JSON.stringify(events).includes('ontology_recognition_load_skill')}));
}catch{process.stdout.write(JSON.stringify({code:'PERSONAL_RECEIPT_READBACK_UNAVAILABLE',stage}));process.exitCode=1;}
finally{await reader?.close();await ctx?.fiber.dispose();}
