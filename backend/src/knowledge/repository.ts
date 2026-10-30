import postgres from 'postgres';
import {drizzle,type PostgresJsDatabase} from 'drizzle-orm/postgres-js';
import {sql} from 'drizzle-orm';
import type {RuntimeConfig} from '../config.ts';
import {DomainError} from '../ontology/domain.ts';
import {SharedRepository} from '../shared/repository.ts';
import {evaluateAccess} from '../shared/domain.ts';

export interface KnowledgeHit {
  documentId: string;
  chunkId: string;
  title: string;
  text: string | null;
  hidden: boolean;
}

/**
 * Search over the knowledge base.
 *
 * Permission is the platform's own field-level ACL, not a second model: the knowledge base is a
 * registered resource, so a principal that may not read it gets nothing, and a role that hides
 * fields gets the hit without them. A chunk whose text is hidden is still reported — the caller
 * learns a document matched without learning what it says, which is the point of a hidden field.
 *
 * Matching is trigram substring (`LIKE`), which is what PostgreSQL can index for Chinese here; the
 * measured comparison lives in `0025_search.sql`.
 */
export class KnowledgeRepository {
  private readonly client: ReturnType<typeof postgres>;
  private readonly db: PostgresJsDatabase<Record<string, never>>;
  constructor(private readonly config: RuntimeConfig, private readonly shared: SharedRepository) {
    this.client = postgres(config.databaseUrl, {max: 4, onnotice: () => {}});
    this.db = drizzle(this.client);
  }

  async search(input: unknown): Promise<{items: KnowledgeHit[]; hiddenFields: string[]}> {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new DomainError('检索请求格式无效。');
    const query = (input as {query?: unknown}).query;
    if (typeof query !== 'string' || !query.trim() || query.length > 200) throw new DomainError('检索词不能为空且不超过 200 字符。', 422, 'INVALID_QUERY');
    const limit = (input as {limit?: unknown}).limit === undefined ? 20 : (input as {limit: unknown}).limit;
    if (!Number.isSafeInteger(limit) || (limit as number) < 1 || (limit as number) > 50) throw new DomainError('检索条数须为 1 至 50。', 422, 'INVALID_LIMIT');

    const {state} = await this.shared.load();
    const principal = this.config.principalId ?? this.config.operatorId;
    const decision = evaluateAccess(state, {subjectId: principal, resourceId: 'knowledge', action: 'read'}, false);
    if (decision.decision !== 'allow') throw new DomainError('当前身份没有知识库检索权限。', 403, 'FORBIDDEN');

    const hidden = new Set(decision.hiddenFields);
    // LIKE metacharacters are escaped so a search term cannot widen its own match.
    const pattern = '%' + query.trim().replace(/[\\%_]/g, '\\$&') + '%';
    const rows = await this.db.transaction(async tx => {
      await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);
      return (await tx.execute(sql`select c.id as chunk_id,c.document_id,d.title,c.text
        from metaontoos_knowledge.chunks c join metaontoos_knowledge.documents d on d.workspace_id=c.workspace_id and d.id=c.document_id
        where c.workspace_id=${this.config.workspaceId} and (c.text like ${pattern} or d.title like ${pattern})
        order by d.title,c.ordinal limit ${limit as number}`)) as unknown as {chunk_id: string; document_id: string; title: string; text: string}[];
    });
    return {
      items: rows.map(row => ({documentId: row.document_id, chunkId: row.chunk_id, title: hidden.has('title') ? '' : row.title, text: hidden.has('text') ? null : row.text, hidden: hidden.has('text')})),
      hiddenFields: [...hidden],
    };
  }

  async close(): Promise<void> {
    await this.client.end();
  }
}
