import postgres from 'postgres';
import {randomUUID} from 'node:crypto';
import {drizzle,type PostgresJsDatabase} from 'drizzle-orm/postgres-js';
import {sql} from 'drizzle-orm';
import type {RuntimeConfig} from '../config.ts';
import {DomainError} from '../ontology/domain.ts';
import {SharedRepository} from '../shared/repository.ts';
import {evaluateAccess} from '../shared/domain.ts';
import {contentKey} from '../shared/identity.ts';

export interface KnowledgeHit {
  documentId: string;
  chunkId: string;
  title: string;
  text: string | null;
  hidden: boolean;
}

export interface KnowledgeDocument {
  id: string;
  title: string;
  sourceKind: 'file' | 'http' | 'manual';
  sourceRef: string;
  contentHash: string | null;
  chunkCount: number;
  createdAt: string;
}

export const KNOWLEDGE_CHUNK_CHARS = 800;
export const KNOWLEDGE_CHUNK_VERSION = 'paragraph-800-v1';
export const KNOWLEDGE_MAX_CHARS = 1_000_000;
export const KNOWLEDGE_MAX_CHUNKS = 2000;

const isRecord=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const text=(value:unknown,label:string,min:number,max:number):string=>{
  if(typeof value!=='string'||value.length<min||value.length>max||value.includes('\u0000'))throw new DomainError(`${label}格式无效。`,422,'INVALID_DOCUMENT');
  return value;
};
const pageInput=(value:unknown):{page:number;pageSize:number}=>{
  if(!isRecord(value))throw new DomainError('列表请求格式无效。',422,'INVALID_REQUEST');
  if(Object.keys(value).some(key=>!['page','pageSize'].includes(key)))throw new DomainError('列表请求包含不支持的参数。',422,'INVALID_REQUEST');
  const integer=(raw:unknown,fallback:number,max:number)=>{if(raw===undefined)return fallback;const parsed=typeof raw==='string'&&/^[1-9][0-9]*$/.test(raw)?Number(raw):raw;if(!Number.isSafeInteger(parsed)||Number(parsed)<1||Number(parsed)>max)throw new DomainError('页码或每页条数无效。',422,'INVALID_REQUEST');return Number(parsed);};
  return {page:integer(value.page,1,1_000_000),pageSize:integer(value.pageSize,20,50)};
};

/**
 * Deterministic paragraph chunking. Offsets are JS string indices (UTF-16 code units) and refer to
 * the exact submitted text, so a citation can be checked by slicing the original content.
 */
export function chunkDocument(content:string):{text:string;startOffset:number;endOffset:number;ordinal:number}[]{
  const chunks:{text:string;startOffset:number;endOffset:number;ordinal:number}[]=[];
  const push=(start:number,end:number)=>{const value=content.slice(start,end);if(!value.trim())return;chunks.push({text:value,startOffset:start,endOffset:end,ordinal:chunks.length});};
  const append=(start:number,end:number)=>{let cursor=start;while(cursor<end){const next=Math.min(end,cursor+KNOWLEDGE_CHUNK_CHARS);push(cursor,next);cursor=next;}};
  let offset=0;
  for(const separator of content.matchAll(/\n\s*\n/g)){append(offset,separator.index??offset);offset=(separator.index??0)+separator[0].length;}
  append(offset,content.length);
  if(!chunks.length)throw new DomainError('文档没有可入库的文本。',422,'EMPTY_DOCUMENT');
  if(chunks.length>KNOWLEDGE_MAX_CHUNKS)throw new DomainError('文档过大，请拆分后再入库。',422,'DOCUMENT_TOO_LARGE');
  return chunks;
}

export class KnowledgeRepository {
  private readonly client: ReturnType<typeof postgres>;
  private readonly db: PostgresJsDatabase<Record<string, never>>;
  constructor(private readonly config: RuntimeConfig, private readonly shared: SharedRepository) {
    this.client = postgres(config.databaseUrl, {max: 4, onnotice: () => {}});
    this.db = drizzle(this.client);
  }

  private async decision(action:'read'|'write'){
    const {state} = await this.shared.load();
    const principal = this.config.principalId ?? this.config.operatorId;
    const result = evaluateAccess(state, {subjectId: principal, resourceId: 'knowledge', action}, false);
    if (result.decision !== 'allow') throw new DomainError(action==='write'?'当前身份没有知识库写入权限。':'当前身份没有知识库检索权限。', 403, 'FORBIDDEN');
    return result;
  }
  private tx<T>(run:(tx:any)=>Promise<T>):Promise<T>{
    return this.db.transaction(async tx=>{
      await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true)`);
      return run(tx);
    });
  }

  /**
   * Ingest is content-addressed: the same bytes return the existing document instead of creating
   * a second copy of the evidence. Chunks and citations are written in the same transaction.
   */
  async ingest(input: unknown): Promise<{document: KnowledgeDocument; reused: boolean}> {
    if (!isRecord(input) || Object.keys(input).some(key=>!['title','content','sourceKind','sourceRef'].includes(key))) throw new DomainError('入库请求格式无效。');
    const title = text(input.title,'标题',1,300);
    const content = text(input.content,'正文',1,KNOWLEDGE_MAX_CHARS);
    const sourceKind = (input.sourceKind === undefined ? 'manual' : input.sourceKind) as 'file'|'http'|'manual';
    if (sourceKind !== 'manual' && sourceKind !== 'file' && sourceKind !== 'http') throw new DomainError('文档来源类型无效。',422,'INVALID_DOCUMENT');
    const sourceRef = input.sourceRef === undefined ? title : text(input.sourceRef,'来源标识',1,500);
    await this.decision('write');
    const contentHash = contentKey(Buffer.from(content,'utf8'));
    const scope = this.config.workspaceId;
    return this.tx(async tx => {
      // Serialise the same content in this workspace; the unique index is the backstop.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${scope+':knowledge:'+contentHash},0))`);
      const existing = await tx.execute(sql`select id,title,source_kind,source_ref,content_hash,created_at,(select count(*)::int from metaontoos_knowledge.chunks c where c.workspace_id=d.workspace_id and c.document_id=d.id) as chunk_count from metaontoos_knowledge.documents d where d.workspace_id=${scope} and d.content_hash=${contentHash} limit 1`) as unknown as {id:string;title:string;source_kind:'file'|'http'|'manual';source_ref:string;content_hash:string;created_at:string|Date;chunk_count:number}[];
      if (existing[0]) return {document: this.document(existing[0]), reused: true};
      const documentId = randomUUID(), chunks = chunkDocument(content);
      await tx.execute(sql`insert into metaontoos_knowledge.documents(workspace_id,id,source_kind,source_ref,title,content_hash) values(${scope},${documentId}::uuid,${sourceKind},${sourceRef},${title},${contentHash})`);
      const rows = chunks.map(chunk=>({id:randomUUID(),ordinal:chunk.ordinal,text:chunk.text,start:chunk.startOffset,ends:chunk.endOffset}));
      await tx.execute(sql`insert into metaontoos_knowledge.chunks(workspace_id,id,document_id,ordinal,text,chunking_version)
        select ${scope},x.id::uuid,${documentId}::uuid,x.ordinal,x.text,${KNOWLEDGE_CHUNK_VERSION} from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as x(id text,ordinal int,text text)`);
      await tx.execute(sql`insert into metaontoos_knowledge.citations(workspace_id,id,chunk_id,document_id,quote,start_offset,end_offset)
        select ${scope},gen_random_uuid(),x.id::uuid,${documentId}::uuid,x.text,x.start,x.ends from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as x(id text,text text,start int,ends int)`);
      return {document:{id:documentId,title,sourceKind,sourceRef,contentHash,chunkCount:rows.length,createdAt:new Date().toISOString()}, reused:false};
    });
  }

  async list(input: unknown): Promise<{items: KnowledgeDocument[]; pagination:{page:number;pageSize:number;total:number;totalPages:number}; hiddenFields:string[]}> {
    const {page,pageSize} = pageInput(input);
    const decision = await this.decision('read');
    const hidden = new Set(decision.hiddenFields), scope = this.config.workspaceId;
    return this.tx(async tx => {
      const [count] = await tx.execute(sql`select count(*)::int as total from metaontoos_knowledge.documents where workspace_id=${scope}`) as unknown as {total:number}[];
      const total = Number(count?.total ?? 0);
      const rows = await tx.execute(sql`select d.id,d.title,d.source_kind,d.source_ref,d.content_hash,d.created_at,count(c.id)::int as chunk_count
        from metaontoos_knowledge.documents d left join metaontoos_knowledge.chunks c on c.workspace_id=d.workspace_id and c.document_id=d.id
        where d.workspace_id=${scope} group by d.id,d.title,d.source_kind,d.source_ref,d.content_hash,d.created_at
        order by d.created_at desc,d.id limit ${pageSize} offset ${(page-1)*pageSize}`) as unknown as {id:string;title:string;source_kind:'file'|'http'|'manual';source_ref:string;content_hash:string|null;created_at:string|Date;chunk_count:number}[];
      return {items: rows.map(row=>({...this.document(row),title:hidden.has('title')?'':row.title,sourceRef:hidden.has('source_ref')?'':row.source_ref})), pagination:{page,pageSize,total,totalPages:Math.max(1,Math.ceil(total/pageSize))}, hiddenFields:[...hidden]};
    });
  }

  async search(input: unknown): Promise<{items: KnowledgeHit[]; hiddenFields: string[]}> {
    if (!isRecord(input)) throw new DomainError('检索请求格式无效。');
    const query = input.query;
    if (typeof query !== 'string' || !query.trim() || query.length > 200) throw new DomainError('检索词不能为空且不超过 200 字符。', 422, 'INVALID_QUERY');
    const limit = input.limit === undefined ? 20 : input.limit;
    if (!Number.isSafeInteger(limit) || (limit as number) < 1 || (limit as number) > 50) throw new DomainError('检索条数须为 1 至 50。', 422, 'INVALID_LIMIT');
    const decision = await this.decision('read');
    const hidden = new Set(decision.hiddenFields), scope = this.config.workspaceId;
    // LIKE metacharacters are escaped so a search term cannot widen its own match.
    const pattern = '%' + query.trim().replace(/[\\%_]/g, '\\$&') + '%';
    const rows = await this.tx(async tx => await tx.execute(sql`select c.id as chunk_id,c.document_id,d.title,c.text
        from metaontoos_knowledge.chunks c join metaontoos_knowledge.documents d on d.workspace_id=c.workspace_id and d.id=c.document_id
        where c.workspace_id=${scope} and (c.text like ${pattern} or d.title like ${pattern})
        order by d.title,c.ordinal limit ${limit as number}`) as unknown as {chunk_id: string; document_id: string; title: string; text: string}[]);
    return {
      items: rows.map(row => ({documentId: row.document_id, chunkId: row.chunk_id, title: hidden.has('title') ? '' : row.title, text: hidden.has('text') ? null : row.text, hidden: hidden.has('text')})),
      hiddenFields: [...hidden],
    };
  }

  private document(row:{id:string;title:string;source_kind:'file'|'http'|'manual';source_ref:string;content_hash:string|null;created_at:string|Date;chunk_count:number}): KnowledgeDocument {
    return {id:row.id,title:row.title,sourceKind:row.source_kind,sourceRef:row.source_ref,contentHash:row.content_hash,chunkCount:Number(row.chunk_count),createdAt:new Date(row.created_at).toISOString()};
  }

  async close(): Promise<void> {
    await this.client.end();
  }
}
