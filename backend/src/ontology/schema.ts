import { pgSchema,text,bigint,jsonb,primaryKey,unique } from 'drizzle-orm/pg-core';
import type { OntologySnapshot,OntologyObject } from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import type { ObjectCreationDraft,DraftCompletion } from '../../../frontend/packages/workbench/src/contracts/object-drafts.ts';
const schema=pgSchema('metaontoos_ontology');
export const workspaces=schema.table('workspaces',{
  id:text('id').primaryKey(),operatorId:text('operator_id').notNull(),revision:bigint('revision',{mode:'number'}).notNull(),snapshot:jsonb('snapshot').$type<OntologySnapshot>().notNull()
});
export const drafts=schema.table('drafts',{
  workspaceId:text('workspace_id').notNull(),id:text('id').notNull(),revision:bigint('revision',{mode:'number'}).notNull(),payload:jsonb('payload').$type<ObjectCreationDraft>().notNull(),
  completionRevision:bigint('completion_revision',{mode:'number'}),completionResult:jsonb('completion_result').$type<DraftCompletion>()
},t=>[primaryKey({columns:[t.workspaceId,t.id]})]);
export const objects=schema.table('objects',{
  workspaceId:text('workspace_id').notNull(),id:text('id').notNull(),key:text('key').notNull(),name:text('name').notNull(),parentId:text('parent_id').notNull(),identifier:text('identifier').notNull(),description:text('description').notNull(),definition:jsonb('definition').$type<OntologyObject>().notNull()
},t=>[primaryKey({columns:[t.workspaceId,t.id]}),unique().on(t.workspaceId,t.key)]);
export const modelHistory=schema.table('model_history',{
  workspaceId:text('workspace_id').notNull(),revision:bigint('revision',{mode:'number'}).notNull(),snapshot:jsonb('snapshot').$type<OntologySnapshot>().notNull()
},t=>[primaryKey({columns:[t.workspaceId,t.revision]})]);
export const draftHistory=schema.table('draft_history',{
  workspaceId:text('workspace_id').notNull(),id:text('id').notNull(),revision:bigint('revision',{mode:'number'}).notNull(),payload:jsonb('payload').$type<ObjectCreationDraft>().notNull()
},t=>[primaryKey({columns:[t.workspaceId,t.id,t.revision]})]);
