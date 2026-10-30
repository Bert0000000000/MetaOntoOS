import {sql,type SQL} from 'drizzle-orm';
import type {RuntimeConfig} from '../config.ts';
import {initialSharedState} from './domain.ts';

/** Executes one already-parameterised statement in the caller's transaction. */
type Execute=(query:SQL)=>Promise<unknown>;

/**
 * The single authoritative workspace root.
 *
 * `metaontoos_shared.workspaces` owns workspace identity; every other schema hangs off it by
 * foreign key. Creating it here (rather than only in the shared bootstrap) makes start-up order
 * irrelevant and stops a second, unconstrained root from appearing on the ontology side.
 *
 * Runs inside the caller's transaction with `metaontoos.workspace_id` / `metaontoos.operator_id`
 * already set, so the workspaces RLS policy admits the row.
 *
 * Returns true only when this call created the root, which matches the bootstrap-history rule
 * already used by SharedRepository: history is written once, by whoever inserted the row.
 */
export async function ensureWorkspaceRoot(execute:Execute,config:Pick<RuntimeConfig,'workspaceId'|'operatorId'>):Promise<boolean>{
  const state=initialSharedState(config.operatorId),snapshot=JSON.stringify(state);
  const rows=await execute(sql`insert into metaontoos_shared.workspaces(id,operator_id,revision,state)
    values(${config.workspaceId},${config.operatorId},0,${snapshot}::jsonb)
    on conflict (id) do nothing
    returning id`) as unknown as {id:string}[];
  if(!rows.length)return false;
  await execute(sql`insert into metaontoos_shared.history(workspace_id,revision,at,actor_id,action,target_id,snapshot)
    values(${config.workspaceId},0,${state.updatedAt},${config.operatorId},'bootstrap',${config.operatorId},${snapshot}::jsonb)
    on conflict (workspace_id,revision) do nothing`);
  return true;
}
