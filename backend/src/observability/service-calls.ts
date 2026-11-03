import postgres from 'postgres';
import {randomUUID} from 'node:crypto';

/**
 * Durable, bounded evidence for semantic-service calls. It records the route template, status and
 * duration under the caller's principal; it never stores query strings, bodies or credentials.
 * Writes are fire-and-forget: an audit failure must never fail the business response.
 */
export interface ServiceCall {
  principalId:string;
  surface:'semantic'|'kernel';
  method:string;
  path:string;
  status:number;
  durationMs:number;
  operationId?:string|null;
}
export function serviceCallSurface(path:string):'semantic'|'kernel'|null {
  if (path.startsWith('/api/data/semantic')) return 'semantic';
  if (path.startsWith('/api/ontology/kernel')) return 'kernel';
  return null;
}
export class ServiceCallLog {
  private readonly client;
  constructor(private readonly config:{databaseUrl:string;workspaceId:string}) {
    this.client = postgres(config.databaseUrl, {max:1, idle_timeout:5, onnotice:()=>{}});
  }
  record(call:ServiceCall):void {
    const workspaceId = this.config.workspaceId;
    void this.client.begin(async tx => {
      await tx`select set_config('metaontoos.workspace_id',${workspaceId},true),set_config('metaontoos.operator_id',${call.principalId},true)`;
      await tx`insert into metaontoos_data.service_calls(workspace_id,id,principal_id,surface,method,path,status,duration_ms,operation_id)
        values(${workspaceId},${randomUUID()}::uuid,${call.principalId},${call.surface},${call.method},${call.path},${call.status},${call.durationMs},${call.operationId ?? null})`;
    }).catch(error=>{if(process.env.METAONTOOS_DEBUG_SERVICE_CALLS)console.error('service-call log failed:',error);});
  }
  /** Shutdown is bounded: a fire-and-forget insert may still be connecting when the app closes. */
  close():Promise<void> { return this.client.end({timeout:5}); }
}
