import {createHash} from 'node:crypto';
import postgres from 'postgres';
import type {RuntimeConfig} from '../config.ts';
import {KernelError} from './contracts.ts';
import {identifier} from './validation.ts';

/**
 * Slice 3A: workspace/model-level serialization for internal model changes.
 *
 * The kernel `saveModel` CAS is scoped to `(modelId, version)`, so two adoptions that both start
 * from the active published head choose two different `auto-kf-*` versions and both pass
 * `expectedRevision = 0`. The head re-read cannot close that window either: both can re-read before
 * either writes. The kernel therefore needs a caller-side critical section around
 *
 *   read head -> plan -> re-read head -> saveInternalDraft
 *
 * so that the second adoption observes the draft the first one created and appends to it (the same
 * outcome two sequential adoptions get) instead of creating a second draft.
 *
 * PostgreSQL session advisory locks provide that coordination across processes. They are only a
 * coordination primitive: the model authority, revisions and idempotency remain in the kernel.
 * The lock connection is deliberately a **separate client** from `OntologyRepository`: holding a
 * reserved connection while opening recognition read/write transactions on the same small pool can
 * deadlock every lock holder against the transactions it still needs.
 */

export const MODEL_CHANGE_LOCK_TIMEOUT='MODEL_CHANGE_LOCK_TIMEOUT';

/** Wait bounds; a caller that cannot get the lock reports an explicit, retryable rejection. */
const defaultTimeoutMs=15_000;
const defaultRetryMs=50;
const defaultMaxConnections=4;

type LockQuery=(strings:TemplateStringsArray,...values:unknown[])=>PromiseLike<readonly Record<string,unknown>[]>;
/** One reserved session; `release` returns it to the dedicated pool. */
export type ModelChangeLockConnection=LockQuery&{release():void};

/** Minimal structural surface of the dedicated PostgreSQL client; real `postgres.Sql` is adapted below. */
export type ModelChangeLockClient={
  reserve():Promise<ModelChangeLockConnection>;
  end(options?:{timeout?:number}):Promise<void>;
};

export interface ModelChangeLock{
  run<T>(scope:{workspaceId:string;modelId:string},callback:()=>Promise<T>):Promise<T>;
  close?():Promise<void>;
}

/**
 * Two int4s derived from SHA-256 of `workspaceId + modelId`. The two-argument advisory-lock form is
 * used because PostgreSQL accepts it without a bigint parameter cast. Stable across processes and
 * restarts; over-serialization (e.g. two kernel namespaces sharing a workspace id) is harmless.
 */
export function modelChangeLockKey(workspaceId:string,modelId:string):readonly[number,number]{
  identifier(workspaceId);identifier(modelId);
  const digest=createHash('sha256').update(`metaontoos:model-change\0${workspaceId}\0${modelId}`).digest();
  return [digest.readInt32BE(0),digest.readInt32BE(4)];
}

const delay=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,Math.max(1,ms)));
const timeoutError=()=>new KernelError(MODEL_CHANGE_LOCK_TIMEOUT,'Timed out waiting for the workspace model change lock');

export class PostgresModelChangeLock implements ModelChangeLock{
  private readonly client:ModelChangeLockClient;private readonly ownsClient:boolean;
  private readonly timeoutMs:number;private readonly retryMs:number;
  constructor(config:Pick<RuntimeConfig,'databaseUrl'>,options:{timeoutMs?:number;retryMs?:number;maxConnections?:number;client?:ModelChangeLockClient}={}){
    this.timeoutMs=options.timeoutMs??defaultTimeoutMs;this.retryMs=options.retryMs??defaultRetryMs;
    this.ownsClient=options.client===undefined;
    // `postgres.Sql` is callable with tagged templates and `reserve()` returns a releasable session;
    // its helper return type is a private thenable, so it is adapted structurally here.
    this.client=options.client??(postgres(config.databaseUrl,{max:options.maxConnections??defaultMaxConnections,onnotice:()=>{}}) as unknown as ModelChangeLockClient);
  }

  /**
   * Reserves one dedicated session, takes the session advisory lock, runs the callback and always
   * releases both. The total wait for a session and for the lock shares one deadline, so a caller
   * cannot queue behind an exhausted pool indefinitely.
   */
  async run<T>(scope:{workspaceId:string;modelId:string},callback:()=>Promise<T>):Promise<T>{
    const [first,second]=modelChangeLockKey(scope.workspaceId,scope.modelId),deadline=Date.now()+this.timeoutMs;
    const connection=await this.reserve(deadline);
    let locked=false;
    try{
      for(;;){
        const [row]=await connection`select pg_try_advisory_lock(${first}::int4,${second}::int4) as locked`;
        if(row?.locked===true){locked=true;break;}
        if(Date.now()>=deadline)throw timeoutError();
        await delay(Math.min(this.retryMs,deadline-Date.now()));
      }
      return await callback();
    }finally{
      if(locked){try{await connection`select pg_advisory_unlock(${first}::int4,${second}::int4)`;}catch{/* the session is being discarded */}}
      connection.release();
    }
  }

  /** A pool-reservation that completes after the deadline must not leak its connection. */
  private async reserve(deadline:number):Promise<ModelChangeLockConnection>{
    if(Date.now()>=deadline)throw timeoutError();
    const pending=this.client.reserve();
    let timer:NodeJS.Timeout|undefined;
    try{
      return await Promise.race([
        pending,
        new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(timeoutError()),deadline-Date.now());}),
      ]);
    }catch(error){
      void pending.then(connection=>connection.release()).catch(()=>{});
      throw error;
    }finally{
      if(timer!==undefined)clearTimeout(timer);
    }
  }

  async close():Promise<void>{if(this.ownsClient)await this.client.end({timeout:5});}
}
