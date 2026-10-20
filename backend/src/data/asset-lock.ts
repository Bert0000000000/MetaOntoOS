import {sql} from 'drizzle-orm';
import type {OntologyTransaction} from '../ontology/repository.ts';
/** Covers absent settings as well as existing rows. Shared admission always precedes this lock.
 * Application uses READ COMMITTED and opens its reader only after lock admission. */
export async function lockWorkspaceAssets(tx:OntologyTransaction,workspaceId:string,write=false){
 const key=JSON.stringify(['application-assets-v1',workspaceId]);
 await tx.execute(write?sql`select pg_advisory_xact_lock(hashtextextended(${key},0))`:sql`select pg_advisory_xact_lock_shared(hashtextextended(${key},0))`);
}
