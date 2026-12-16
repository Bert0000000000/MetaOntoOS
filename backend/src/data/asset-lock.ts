import {sql} from 'drizzle-orm';
import type {OntologyTransaction} from '../ontology/repository.ts';
/** One key for transactional application writes and the publication guard's session lock. */
export function workspaceAssetsLockKey(workspaceId:string){return JSON.stringify(['application-assets-v1',workspaceId]);}
/** Covers absent settings as well as existing rows. Shared admission always precedes this lock.
 * Application uses READ COMMITTED and opens its reader only after lock admission. */
export async function lockWorkspaceAssets(tx:OntologyTransaction,workspaceId:string,write=false){
 const key=workspaceAssetsLockKey(workspaceId);
 await tx.execute(write?sql`select pg_advisory_xact_lock(hashtextextended(${key},0))`:sql`select pg_advisory_xact_lock_shared(hashtextextended(${key},0))`);
}
/**
 * Application writes must not read the active model before this transaction owns the shared lock.
 * Otherwise a publication could verify no application follows the old snapshot and commit before
 * the application inserts itself using that already-read snapshot.
 */
export async function readAfterSharedAssetLock<T>(tx:OntologyTransaction,workspaceId:string,read:()=>Promise<T>):Promise<T>{
 await lockWorkspaceAssets(tx,workspaceId);
 return read();
}
