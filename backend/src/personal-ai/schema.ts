import {pgSchema,text,bigint,jsonb,primaryKey} from 'drizzle-orm/pg-core';
import type {PersonalAiState} from '../../../frontend/packages/workbench/src/contracts/personal-ai.ts';
const personal=pgSchema('metaontoos_personal_ai');
export const configs=personal.table('configs',{workspaceId:text('workspace_id').notNull(),accountId:text('account_id').notNull(),revision:bigint('revision',{mode:'number'}).notNull(),state:jsonb('state').$type<PersonalAiState>().notNull()},t=>[primaryKey({columns:[t.workspaceId,t.accountId]})]);
export const secrets=personal.table('secrets',{workspaceId:text('workspace_id').notNull(),accountId:text('account_id').notNull(),providerId:text('provider_id').notNull(),version:bigint('version',{mode:'number'}).notNull(),envelope:text('envelope').notNull()},t=>[primaryKey({columns:[t.workspaceId,t.accountId,t.providerId,t.version]})]);
