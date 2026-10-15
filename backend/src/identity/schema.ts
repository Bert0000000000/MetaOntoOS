import {pgSchema,text,timestamp,primaryKey} from 'drizzle-orm/pg-core';

const identity=pgSchema('metaontoos_identity');
export const accounts=identity.table('accounts',{
  workspaceId:text('workspace_id').notNull(),id:text('id').notNull(),principalId:text('principal_id').notNull(),email:text('email').notNull(),createdAt:timestamp('created_at',{withTimezone:true,mode:'string'}).notNull().defaultNow()
},table=>[primaryKey({columns:[table.workspaceId,table.id]})]);
export const sessions=identity.table('sessions',{
  workspaceId:text('workspace_id').notNull(),id:text('id').notNull(),accountId:text('account_id').notNull(),cookieDigest:text('cookie_digest').notNull(),envelope:text('envelope').notNull(),
  providerExpiresAt:timestamp('provider_expires_at',{withTimezone:true,mode:'string'}).notNull(),createdAt:timestamp('created_at',{withTimezone:true,mode:'string'}).notNull(),expiresAt:timestamp('expires_at',{withTimezone:true,mode:'string'}).notNull(),revokedAt:timestamp('revoked_at',{withTimezone:true,mode:'string'})
},table=>[primaryKey({columns:[table.workspaceId,table.id]})]);
