import {pgSchema,text,bigint,jsonb,primaryKey} from 'drizzle-orm/pg-core';
import type {SharedState} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
const shared=pgSchema('metaontoos_shared');
export const workspaces=shared.table('workspaces',{id:text('id').primaryKey(),operatorId:text('operator_id').notNull(),revision:bigint('revision',{mode:'number'}).notNull(),state:jsonb('state').$type<SharedState>().notNull()});
export const history=shared.table('history',{workspaceId:text('workspace_id').notNull(),revision:bigint('revision',{mode:'number'}).notNull(),at:text('at').notNull(),actorId:text('actor_id').notNull(),action:text('action').notNull(),targetId:text('target_id').notNull(),snapshot:jsonb('snapshot').$type<SharedState>().notNull()},t=>[primaryKey({columns:[t.workspaceId,t.revision]})]);
export const secrets=shared.table('secrets',{workspaceId:text('workspace_id').notNull(),id:text('id').notNull(),version:bigint('version',{mode:'number'}).notNull(),envelope:text('envelope').notNull()},t=>[primaryKey({columns:[t.workspaceId,t.id,t.version]})]);
