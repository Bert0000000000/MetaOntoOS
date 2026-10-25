import {harness,mapping} from './live.mjs';
import {createRequire} from 'node:module';
import {MappingRepository} from '../../backend/src/data-mapping/repository.ts';
import {DataMappingService} from '../../backend/src/data-mapping/service.ts';
import {IdentityService} from '../../backend/src/identity/service.ts';
const h=await harness();console.log('HTTP',JSON.stringify(await h.call(mapping+'/runs?page=1&pageSize=20')));
const identity=new IdentityService(h.saved.config),service=new DataMappingService(h.saved.config);try{const actor=await identity.resolve(h.state.adminCookie);const result=await service.runs(actor,1,20);console.log('actual service count',result.total);}catch(e){console.log('actual service error',e.name,e.message,e.stack);}finally{await service.close();await identity.close();}
const require=createRequire(new URL('../../backend/package.json',import.meta.url)),postgres=require('postgres'),{drizzle}=require('drizzle-orm/postgres-js'),{sql}=require('drizzle-orm'),client=postgres(h.saved.config.databaseUrl,{max:1,onnotice:()=>{}}),db=drizzle(client);
try{await db.transaction(async tx=>{await tx.execute(sql`SET TRANSACTION READ ONLY`);await tx.execute(sql`select set_config('metaontoos.workspace_id',${h.saved.plan.workspaceId},true),set_config('metaontoos.operator_id','g3_admin',true)`);try{const r=await new MappingRepository().list({transaction:tx,workspaceId:h.saved.plan.workspaceId,principalId:'g3_admin'},1,20);console.log('list count',r.total);}catch(e){console.log('list error',e.name,e.message?.replace(/postgres(?:ql)?:\/\/\S+/g,'[redacted]'),e.cause?.code,e.cause?.message);}});}finally{await client.end();}
