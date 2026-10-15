import postgres from 'postgres';
import {drizzle,type PostgresJsDatabase} from 'drizzle-orm/postgres-js';
import {eq,and,desc,sql} from 'drizzle-orm';
import {randomUUID} from 'node:crypto';
import type {RuntimeConfig} from '../config.ts';
import type {SharedState,SharedSnapshot,SharedCommand,SharedChange,AccessRequest,SharedAction} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import {DomainError} from '../ontology/domain.ts';
import {initialSharedState,applySharedCommand,assertSharedAccess,evaluateAccess,checkCredential,resolveParameter} from './domain.ts';
import {sealSecret,openSecret} from './vault.ts';
import * as schema from './schema.ts';
type Database=PostgresJsDatabase<typeof schema>;
type Tx=Parameters<Parameters<Database['transaction']>[0]>[0];
export class SharedRepository {
  private readonly client;private readonly db:Database;
  constructor(private readonly config:RuntimeConfig){this.client=postgres(config.databaseUrl,{max:6,onnotice:()=>{}});this.db=drizzle(this.client,{schema});}
  private async transaction<T>(run:(tx:Tx,state:SharedState)=>Promise<T>):Promise<T> {
    return this.db.transaction(async tx=>{
      await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);
      const initial=initialSharedState(this.config.operatorId);
      const inserted=await tx.insert(schema.workspaces).values({id:this.config.workspaceId,operatorId:this.config.operatorId,revision:0,state:initial}).onConflictDoNothing().returning();
      const [row]=await tx.select().from(schema.workspaces).where(eq(schema.workspaces.id,this.config.workspaceId)).for('update');
      if(!row)throw new DomainError('当前身份无权访问共享工作区。',403,'FORBIDDEN');
      if(inserted.length)await tx.insert(schema.history).values({workspaceId:this.config.workspaceId,revision:0,at:initial.updatedAt,actorId:this.config.operatorId,action:'bootstrap',targetId:this.config.operatorId,snapshot:initial});
      return run(tx,row.state);
    });
  }
  private snapshot(state:SharedState):SharedSnapshot {return {state,operatorId:this.config.operatorId,canManage:!this.config.sharedReadOnly&&evaluateAccess(state,{subjectId:this.config.operatorId,resourceId:'shared',action:'manage'},false).decision==='allow',runtime:{dsh:'not-connected',identity:'host-bound'}};}
  load():Promise<SharedSnapshot>{return this.transaction(async(_tx,state)=>{assertSharedAccess(state,this.config.operatorId,'shared','read');return this.snapshot(state);});}
  authorize(resourceId:string,action:SharedAction):Promise<void>{return this.transaction(async(_tx,state)=>assertSharedAccess(state,this.config.operatorId,resourceId,action));}
  command(input:SharedCommand):Promise<SharedSnapshot>{
    if(this.config.sharedReadOnly)throw new DomainError('当前服务以只读权限提供共享配置。',403,'FORBIDDEN');
    return this.transaction(async(tx,state)=>{
      // Copy and strip the write-only material before domain validation or history storage.
      const command=structuredClone(input),p=command.payload;
      if(!p||typeof p!=='object'||Array.isArray(p))throw new DomainError('配置内容无效。');
      const secret=p.secret;delete p.secret;
      const credentialAction=['credential-save','credential-rotate'].includes(command.action);
      if(secret!==undefined&&!credentialAction)throw new DomainError('此操作不能提交凭据材料。');
      if(command.action==='credential-save'&&p.id===undefined)p.id=randomUUID();
      const old=state.credentials.find(x=>x.id===p.id);
      const newSecret=command.action==='credential-rotate'||command.action==='credential-save'&&!old;
      if(!newSecret&&secret!==undefined)throw new DomainError('更换凭据内容请使用轮换操作。');
      const next=applySharedCommand(state,this.config.operatorId,command);
      if(newSecret){const c=next.credentials.find(x=>x.id===p.id)!;
        const envelope=sealSecret(secret,this.config.vaultKey,`${this.config.workspaceId}:${c.id}:${c.version}`);
        await tx.insert(schema.secrets).values({workspaceId:this.config.workspaceId,id:c.id,version:c.version,envelope});
      }
      const [row]=await tx.update(schema.workspaces).set({revision:next.revision,state:next}).where(and(eq(schema.workspaces.id,this.config.workspaceId),eq(schema.workspaces.revision,input.revision))).returning();
      if(!row)throw new DomainError('修订已变化，请重新读取并核对。',409,'REVISION_CONFLICT');
      await tx.insert(schema.history).values({workspaceId:this.config.workspaceId,revision:next.revision,at:next.updatedAt,actorId:this.config.operatorId,action:command.action,targetId:typeof p.id==='string'?p.id:'',snapshot:next});
      return this.snapshot(next);
    });
  }
  history():Promise<SharedChange[]>{return this.transaction(async(tx,state)=>{assertSharedAccess(state,this.config.operatorId,'shared','read');return tx.select({revision:schema.history.revision,at:schema.history.at,actorId:schema.history.actorId,action:schema.history.action,targetId:schema.history.targetId}).from(schema.history).where(eq(schema.history.workspaceId,this.config.workspaceId)).orderBy(desc(schema.history.revision)).limit(100);});}
  evaluate(input:AccessRequest){return this.transaction(async(_tx,state)=>{assertSharedAccess(state,this.config.operatorId,'shared','read');return evaluateAccess(state,input);});}
  credentialCheck(input:{id:string;subjectId:string;resourceId:string}){return this.transaction(async(_tx,state)=>{assertSharedAccess(state,this.config.operatorId,'shared','read');return checkCredential(state,input);});}
  parameter(centre:string,key:string){return this.transaction(async(_tx,state)=>{assertSharedAccess(state,this.config.operatorId,'shared','read');return resolveParameter(state,centre,key);});}
  /** Trusted provider only. Never register a browser route returning this value. */
  readCredential(id:string,resourceId:string):Promise<string>{return this.transaction(async(tx,state)=>{
    const check=checkCredential(state,{id,subjectId:this.config.operatorId,resourceId});if(!check.ok)throw new DomainError(check.reason,403,'FORBIDDEN');
    assertSharedAccess(state,this.config.operatorId,resourceId,'read');
    const [row]=await tx.select().from(schema.secrets).where(and(eq(schema.secrets.workspaceId,this.config.workspaceId),eq(schema.secrets.id,id),eq(schema.secrets.version,check.version!)));
    if(!row)throw new DomainError('凭据材料不可用。',503,'VAULT_UNAVAILABLE');return openSecret(row.envelope,this.config.vaultKey,`${this.config.workspaceId}:${id}:${check.version}`);
  });}
  async close():Promise<void>{await this.client.end();}
}
