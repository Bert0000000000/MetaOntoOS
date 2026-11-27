import postgres from 'postgres';
import {createHash,randomUUID} from 'node:crypto';
import {drizzle,type PostgresJsDatabase} from 'drizzle-orm/postgres-js';
import {sql} from 'drizzle-orm';
import type {EmbeddingConfig,RuntimeConfig} from '../config.ts';
import {DomainError} from '../ontology/domain.ts';
import {SharedRepository} from '../shared/repository.ts';
import {evaluateAccess} from '../shared/domain.ts';
import {contentKey} from '../shared/identity.ts';
import {decodeAssetIdentity} from '../data/domain.ts';
import {embedTexts,embeddingIndexVersion} from './embedding.ts';
import type {KnowledgeCombinedHit,KnowledgeDataSource} from '../../../frontend/packages/workbench/src/contracts/knowledge.ts';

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
  sourceKind: 'dataset' | 'asset' | 'file' | 'http' | 'manual';
  sourceRef: string;
  sourceId: string | null;
  sourceDigest: string | null;
  contentHash: string | null;
  chunkCount: number;
  createdAt: string;
}

interface ResolvedKnowledgeSource extends KnowledgeDataSource { label: string; digest: string }

const digestOf=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
/**
 * Parse the mandatory Data Center reference. Knowledge never accepts free-form uploads: the source
 * identity is what lets a document be traced back to a data asset or dataset revision.
 */
function knowledgeSource(value:unknown):KnowledgeDataSource{
 if(value===undefined)throw new DomainError('知识接入必须引用数据中心的数据资产或数据集来源，不能直接手工入库。',422,'KNOWLEDGE_SOURCE_REQUIRED');
 if(!isRecord(value)||Object.keys(value).some(key=>!['kind','id'].includes(key))||(value.kind!=='dataset'&&value.kind!=='asset')||typeof value.id!=='string'||!value.id.trim()||value.id.length>1500)throw new DomainError('数据中心来源引用无效。',422,'INVALID_KNOWLEDGE_SOURCE');
 return {kind:value.kind,id:value.id};
}

export const KNOWLEDGE_CHUNK_CHARS = 800;
export const KNOWLEDGE_CHUNK_VERSION = 'paragraph-800-v1';
export const KNOWLEDGE_MAX_CHARS = 1_000_000;
export const KNOWLEDGE_MAX_CHUNKS = 2000;

const isRecord=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const text=(value:unknown,label:string,min:number,max:number):string=>{
  if(typeof value!=='string'||value.length<min||value.length>max||value.includes('\u0000'))throw new DomainError(`${label}格式无效。`,422,'INVALID_DOCUMENT');
  // U+FFFD means an earlier decoder already lost the original bytes. Accepting it would make
  // the corruption permanent and silently break retrieval, so reject the write at the boundary.
  if(value.includes('\uFFFD'))throw new DomainError(`${label}包含无法解码的字符，请以 UTF-8 重新导出后入库。`,422,'INVALID_ENCODING');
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
   * Resolve a Data Center source with read-only queries against the tables the Data Center owns.
   * The digest binds the ingested knowledge to the exact asset/dataset revision observed here, so a
   * later source change is visible instead of silently rewriting provenance. This method never
   * inserts, updates or deletes anything outside `metaontoos_knowledge`.
   */
  private async resolveSource(tx:any, source:KnowledgeDataSource):Promise<ResolvedKnowledgeSource>{
    const scope=this.config.workspaceId;
    if(source.kind==='dataset'){
      if(!/^[a-f0-9]{64}$/.test(source.id))throw new DomainError('数据中心数据集标识无效。',422,'INVALID_KNOWLEDGE_SOURCE');
      const rows=await tx.execute(sql`select d.id,d.revision,d.updated_at,d.current_run_id,d.payload->>'name' as name,d.payload->>'status' as status
        from metaontoos_data.integration_datasets d where d.workspace_id=${scope} and d.id=${source.id} limit 1`) as unknown as {id:string;revision:string|number;updated_at:string|Date;current_run_id:string|null;name:string|null;status:string|null}[];
      const row=rows[0];
      if(!row)throw new DomainError(`数据中心数据集 ${source.id} 不存在或不属于当前工作区。`,422,'KNOWLEDGE_SOURCE_NOT_FOUND');
      if(row.status==='disabled')throw new DomainError(`数据中心数据集 ${source.id} 已停用。`,422,'KNOWLEDGE_SOURCE_UNAVAILABLE');
      const label=((row.name??'').trim()||`数据集 ${source.id.slice(0,12)}`).slice(0,500);
      return {...source,label,digest:digestOf({kind:'dataset',id:row.id,revision:Number(row.revision),updatedAt:row.updated_at,currentRunId:row.current_run_id})};
    }
    let key:{datasetId:string;kind:'table'|'document';sheet:string};
    try{key=decodeAssetIdentity(source.id);}catch{throw new DomainError('数据中心资产标识无效。',422,'INVALID_KNOWLEDGE_SOURCE');}
    const stored=await tx.execute(sql`select d.id,d.sha256,d.created_at,s.name,s.status,coalesce(s.revision,0) as revision,s.updated_at
      from metaontoos_ontology.recognition_data_sets d
      left join metaontoos_data.asset_settings s on s.workspace_id=d.workspace_id and s.dataset_id=d.id and s.kind=${key.kind} and s.sheet=${key.sheet}
      where d.workspace_id=${scope} and d.id=${key.datasetId}
        and ((${key.kind}='table' and exists(select 1 from jsonb_array_elements(coalesce(d.metadata->'tables','[]'::jsonb)) t where t->>'sheet'=${key.sheet}))
          or (${key.kind}='document' and jsonb_array_length(coalesce(d.metadata->'blocks','[]'::jsonb))>0)) limit 1`) as unknown as {id:string;sha256:string|null;created_at:string|Date;name:string|null;status:string|null;revision:string|number;updated_at:string|Date|null}[];
    const row=stored[0];
    if(row){
      if(row.status==='disabled')throw new DomainError(`数据中心资产 ${source.id} 已停用。`,422,'KNOWLEDGE_SOURCE_UNAVAILABLE');
      const label=((row.name??'').trim()||(key.kind==='table'?key.sheet:'正文资料')).slice(0,500);
      return {...source,label,digest:digestOf({kind:'asset',id:source.id,dataset:key.datasetId,assetKind:key.kind,sheet:key.sheet,sha256:row.sha256,revision:Number(row.revision),updatedAt:row.updated_at??row.created_at})};
    }
    // Integration datasets become Data Center assets under the fixed `接口记录` sheet.
    if(key.kind==='table'&&key.sheet==='接口记录'){
      const integration=await tx.execute(sql`select d.id,d.revision,d.updated_at,d.current_run_id,d.payload->>'name' as name,d.payload->>'status' as status,s.payload->>'status' as source_status
        from metaontoos_data.integration_datasets d join metaontoos_data.http_sources s on s.workspace_id=d.workspace_id and s.id=d.source_id
        where d.workspace_id=${scope} and d.id=${key.datasetId} limit 1`) as unknown as {id:string;revision:string|number;updated_at:string|Date;current_run_id:string|null;name:string|null;status:string|null;source_status:string|null}[];
      const sourceRow=integration[0];
      if(sourceRow){
        if(sourceRow.status==='disabled'||sourceRow.source_status==='disabled')throw new DomainError(`数据中心资产 ${source.id} 已停用。`,422,'KNOWLEDGE_SOURCE_UNAVAILABLE');
        const label=((sourceRow.name??'').trim()||`接口数据集 ${key.datasetId.slice(0,12)}`).slice(0,500);
        return {...source,label,digest:digestOf({kind:'asset',id:source.id,dataset:key.datasetId,assetKind:key.kind,sheet:key.sheet,revision:Number(sourceRow.revision),updatedAt:sourceRow.updated_at,currentRunId:sourceRow.current_run_id})};
      }
    }
    throw new DomainError(`数据中心资产 ${source.id} 不存在或不属于当前工作区。`,422,'KNOWLEDGE_SOURCE_NOT_FOUND');
  }

  /**
   * Ingest is content-addressed: the same bytes return the existing document instead of creating
   * a second copy of the evidence. Chunks and citations are written in the same transaction.
   */
  async ingest(input: unknown): Promise<{document: KnowledgeDocument; reused: boolean}> {
    if (!isRecord(input) || Object.keys(input).some(key=>!['title','content','source'].includes(key))) throw new DomainError('入库请求格式无效；知识接入必须引用数据中心来源。',422,'INVALID_DOCUMENT');
    const title = text(input.title,'标题',1,300);
    const content = text(input.content,'正文',1,KNOWLEDGE_MAX_CHARS);
    const sourceRef = knowledgeSource(input.source);
    await this.decision('write');
    const contentHash = contentKey(Buffer.from(content,'utf8'));
    const scope = this.config.workspaceId, chunks = chunkDocument(content), embedding = this.config.embedding;
    // Resolve the Data Center source before the embedding network call: an unknown or disabled
    // source must not cost model work, and source absence is rejected before any write is possible.
    await this.tx(tx=>this.resolveSource(tx,sourceRef));
    // Embedding is a network call: keep it outside the transaction so no workspace lock is held.
    const vectors = embedding ? await embedTexts(embedding, chunks.map(chunk=>chunk.text)) : undefined;
    return this.tx(async tx => {
      // Serialise the same content in this workspace; the unique index is the backstop.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${scope+':knowledge:'+contentHash},0))`);
      const source = await this.resolveSource(tx,sourceRef);
      const existing = await tx.execute(sql`select d.id,d.title,d.source_kind,d.source_ref,d.source_id,d.source_digest,d.content_hash,d.created_at,(select count(*)::int from metaontoos_knowledge.chunks c where c.workspace_id=d.workspace_id and c.document_id=d.id) as chunk_count from metaontoos_knowledge.documents d where d.workspace_id=${scope} and d.content_hash=${contentHash} limit 1`) as unknown as {id:string;title:string;source_kind:'dataset'|'asset'|'file'|'http'|'manual';source_ref:string;source_id:string|null;source_digest:string|null;content_hash:string;created_at:string|Date;chunk_count:number}[];
      if (existing[0]) {
        if(existing[0].source_kind!==source.kind||existing[0].source_id!==source.id||existing[0].source_digest!==source.digest) throw new DomainError('相同内容已从其他数据中心来源入库，请核对来源或正文。',409,'KNOWLEDGE_SOURCE_CONFLICT');
        if (embedding && vectors) await this.backfillEmbeddings(tx, scope, existing[0].id, embedding, vectors);
        return {document: this.document(existing[0]), reused: true};
      }
      const documentId = randomUUID();
      await tx.execute(sql`insert into metaontoos_knowledge.documents(workspace_id,id,source_kind,source_ref,source_id,source_digest,title,content_hash) values(${scope},${documentId}::uuid,${source.kind},${source.label},${source.id},${source.digest},${title},${contentHash})`);
      const rows = chunks.map(chunk=>({id:randomUUID(),ordinal:chunk.ordinal,text:chunk.text,start:chunk.startOffset,ends:chunk.endOffset}));
      await tx.execute(sql`insert into metaontoos_knowledge.chunks(workspace_id,id,document_id,ordinal,text,chunking_version)
        select ${scope},x.id::uuid,${documentId}::uuid,x.ordinal,x.text,${KNOWLEDGE_CHUNK_VERSION} from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as x(id text,ordinal int,text text)`);
      await tx.execute(sql`insert into metaontoos_knowledge.citations(workspace_id,id,chunk_id,document_id,quote,start_offset,end_offset)
        select ${scope},gen_random_uuid(),x.id::uuid,${documentId}::uuid,x.text,x.start,x.ends from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as x(id text,text text,start int,ends int)`);
      if (embedding && vectors) await this.insertEmbeddings(tx, scope, embedding, rows.map(row=>row.id), vectors);
      return {document:{id:documentId,title,sourceKind:source.kind,sourceRef:source.label,sourceId:source.id,sourceDigest:source.digest,contentHash,chunkCount:rows.length,createdAt:new Date().toISOString()}, reused:false};
    });
  }

  private async insertEmbeddings(tx:any,scope:string,config:EmbeddingConfig,chunkIds:string[],vectors:number[][]){
    const indexVersion=embeddingIndexVersion(config,KNOWLEDGE_CHUNK_VERSION);
    const rows=chunkIds.map((chunkId,index)=>({id:randomUUID(),chunk_id:chunkId,embedding:JSON.stringify(vectors[index])}));
    await tx.execute(sql`insert into metaontoos_knowledge.embeddings(workspace_id,id,chunk_id,model,dimension,metric,chunking_version,index_version,embedding)
      select ${scope},x.id::uuid,x.chunk_id::uuid,${config.model},${config.dimension},${config.metric},${KNOWLEDGE_CHUNK_VERSION},${indexVersion},x.embedding::vector
      from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as x(id text,chunk_id text,embedding text)
      on conflict (workspace_id,chunk_id,model,chunking_version,index_version) do nothing`);
  }
  /** Content uploaded before a model was configured gains vectors on the next identical ingest. */
  private async backfillEmbeddings(tx:any,scope:string,documentId:string,config:EmbeddingConfig,vectors:number[][]){
    const indexVersion=embeddingIndexVersion(config,KNOWLEDGE_CHUNK_VERSION);
    const chunks=await tx.execute(sql`select c.id,c.ordinal from metaontoos_knowledge.chunks c left join metaontoos_knowledge.embeddings e on e.workspace_id=c.workspace_id and e.chunk_id=c.id and e.model=${config.model} and e.chunking_version=${KNOWLEDGE_CHUNK_VERSION} and e.index_version=${indexVersion} where c.workspace_id=${scope} and c.document_id=${documentId} and e.chunk_id is null order by c.ordinal`) as unknown as {id:string;ordinal:number}[];
    const pending=chunks.filter(chunk=>vectors[chunk.ordinal]);
    if(pending.length)await this.insertEmbeddings(tx,scope,config,pending.map(chunk=>chunk.id),pending.map(chunk=>vectors[chunk.ordinal]!));
  }

  async similar(input: unknown): Promise<{items:{documentId:string;chunkId:string;title:string;text:string|null;hidden:boolean;distance:number}[];model:string;dimension:number;metric:string;hiddenFields:string[]}> {
    if(!isRecord(input)||Object.keys(input).some(key=>!['query','limit'].includes(key)))throw new DomainError('语义检索请求格式无效。',422,'INVALID_REQUEST');
    const query=input.query;
    if(typeof query!=='string'||!query.trim()||query.length>200)throw new DomainError('检索词不能为空且不超过 200 字符。',422,'INVALID_QUERY');
    const limit=input.limit===undefined?10:input.limit;
    if(!Number.isSafeInteger(limit)||(limit as number)<1||(limit as number)>20)throw new DomainError('检索条数须为 1 至 20。',422,'INVALID_LIMIT');
    const config=this.config.embedding;
    if(!config)throw new DomainError('语义检索尚未配置嵌入模型。',422,'EMBEDDING_NOT_CONFIGURED');
    const decision=await this.decision('read'),hidden=new Set(decision.hiddenFields),scope=this.config.workspaceId;
    const [vector]=await embedTexts(config,[query.trim()]),literal=JSON.stringify(vector);
    const operator=sql.raw(config.metric==='cosine'?'<=>':config.metric==='l2'?'<->':'<#>'),typed=sql.raw('vector('+config.dimension+')');
    const rows=await this.tx(async tx=>await tx.execute(sql`select c.id as chunk_id,c.document_id,d.title,c.text,e.embedding::${typed} ${operator} ${literal}::vector as distance
      from metaontoos_knowledge.embeddings e
      join metaontoos_knowledge.chunks c on c.workspace_id=e.workspace_id and c.id=e.chunk_id
      join metaontoos_knowledge.documents d on d.workspace_id=c.workspace_id and d.id=c.document_id
      where e.workspace_id=${scope} and e.model=${config.model} and e.dimension=${config.dimension} and e.metric=${config.metric}
      order by e.embedding::${typed} ${operator} ${literal}::vector limit ${limit as number}`) as unknown as {chunk_id:string;document_id:string;title:string;text:string;distance:number}[]);
    return {items:rows.map(row=>({documentId:row.document_id,chunkId:row.chunk_id,title:hidden.has('title')?'':row.title,text:hidden.has('text')?null:row.text,hidden:hidden.has('text'),distance:Number(row.distance)})),model:config.model,dimension:config.dimension,metric:config.metric,hiddenFields:[...hidden]};
  }

  /**
   * Combined retrieval: lexical substring matching always runs; vector search runs only when an
   * embedding model is configured. Each hit records which engines matched it and a citation offset,
   * so a result can be traced back to the authorized original text instead of trusting a score.
   */
  async combined(input: unknown): Promise<{items:KnowledgeCombinedHit[];lexical:{configured:true};semantic:{configured:boolean;model:string|null;dimension:number|null;metric:string|null;reason:string|null};hiddenFields:string[]}> {
    if(!isRecord(input)||Object.keys(input).some(key=>!['query','limit'].includes(key)))throw new DomainError('组合检索请求格式无效。',422,'INVALID_REQUEST');
    const query=input.query;
    if(typeof query!=='string'||!query.trim()||query.length>200)throw new DomainError('检索词不能为空且不超过 200 字符。',422,'INVALID_QUERY');
    const limit=input.limit===undefined?10:input.limit;
    if(!Number.isSafeInteger(limit)||(limit as number)<1||(limit as number)>20)throw new DomainError('检索条数须为 1 至 20。',422,'INVALID_LIMIT');
    const decision=await this.decision('read'),hidden=new Set(decision.hiddenFields),scope=this.config.workspaceId;
    const pattern='%'+query.trim().replace(/[\%_]/g,'\$&')+'%';
    const lexical=await this.tx(async tx=>await tx.execute(sql`select c.id as chunk_id,c.document_id,d.title,c.text,c.ordinal,ct.start_offset,ct.end_offset
      from metaontoos_knowledge.chunks c
      join metaontoos_knowledge.documents d on d.workspace_id=c.workspace_id and d.id=c.document_id
      left join lateral (select start_offset,end_offset from metaontoos_knowledge.citations where workspace_id=c.workspace_id and chunk_id=c.id order by start_offset limit 1) ct on true
      where c.workspace_id=${scope} and (c.text like ${pattern} or d.title like ${pattern})
      order by d.title,c.ordinal limit ${limit as number}`)) as unknown as {chunk_id:string;document_id:string;title:string;text:string;ordinal:number;start_offset:number|null;end_offset:number|null}[];
    const config=this.config.embedding;
    let semantic:Array<{chunk_id:string;document_id:string;title:string;text:string;ordinal:number;start_offset:number|null;end_offset:number|null;distance:number}>=[] as never;
    let semanticInfo={configured:Boolean(config),model:config?.model??null,dimension:config?.dimension??null,metric:config?.metric??null,reason:config?null as string|null:'EMBEDDING_NOT_CONFIGURED'};
    if(config){
      const [vector]=await embedTexts(config,[query.trim()]),literal=JSON.stringify(vector);
      const operator=sql.raw(config.metric==='cosine'?'<=>':config.metric==='l2'?'<->':'<#>'),typed=sql.raw('vector('+config.dimension+')');
      semantic=await this.tx(async tx=>await tx.execute(sql`select c.id as chunk_id,c.document_id,d.title,c.text,c.ordinal,ct.start_offset,ct.end_offset,
        e.embedding::${typed} ${operator} ${literal}::vector as distance
        from metaontoos_knowledge.embeddings e
        join metaontoos_knowledge.chunks c on c.workspace_id=e.workspace_id and c.id=e.chunk_id
        join metaontoos_knowledge.documents d on d.workspace_id=c.workspace_id and d.id=c.document_id
        left join lateral (select start_offset,end_offset from metaontoos_knowledge.citations where workspace_id=c.workspace_id and chunk_id=c.id order by start_offset limit 1) ct on true
        where e.workspace_id=${scope} and e.model=${config.model} and e.dimension=${config.dimension} and e.metric=${config.metric}
        order by e.embedding::${typed} ${operator} ${literal}::vector limit ${limit as number}`)) as unknown as typeof semantic;
    }
    const merged=new Map<string,KnowledgeCombinedHit>();
    for(const row of lexical)merged.set(row.chunk_id,{documentId:row.document_id,chunkId:row.chunk_id,title:hidden.has('title')?'':row.title,text:hidden.has('text')?null:row.text,hidden:hidden.has('text'),matchedBy:['lexical'],distance:null,ordinal:Number(row.ordinal),startOffset:row.start_offset===null?null:Number(row.start_offset),endOffset:row.end_offset===null?null:Number(row.end_offset)});
    for(const row of semantic){
      const prior=merged.get(row.chunk_id);
      if(prior){prior.matchedBy=['lexical','semantic'];prior.distance=Number(row.distance);continue;}
      merged.set(row.chunk_id,{documentId:row.document_id,chunkId:row.chunk_id,title:hidden.has('title')?'':row.title,text:hidden.has('text')?null:row.text,hidden:hidden.has('text'),matchedBy:['semantic'],distance:Number(row.distance),ordinal:Number(row.ordinal),startOffset:row.start_offset===null?null:Number(row.start_offset),endOffset:row.end_offset===null?null:Number(row.end_offset)});
    }
    const items=[...merged.values()].sort((a,b)=>(a.distance??Number.POSITIVE_INFINITY)-(b.distance??Number.POSITIVE_INFINITY)||a.documentId.localeCompare(b.documentId)||a.ordinal-b.ordinal).slice(0,limit as number);
    return {items,lexical:{configured:true},semantic:semanticInfo,hiddenFields:[...hidden]};
  }

  async list(input: unknown): Promise<{items: KnowledgeDocument[]; pagination:{page:number;pageSize:number;total:number;totalPages:number}; hiddenFields:string[]}> {
    const {page,pageSize} = pageInput(input);
    const decision = await this.decision('read');
    const hidden = new Set(decision.hiddenFields), scope = this.config.workspaceId;
    return this.tx(async tx => {
      const [count] = await tx.execute(sql`select count(*)::int as total from metaontoos_knowledge.documents where workspace_id=${scope}`) as unknown as {total:number}[];
      const total = Number(count?.total ?? 0);
      const rows = await tx.execute(sql`select d.id,d.title,d.source_kind,d.source_ref,d.source_id,d.source_digest,d.content_hash,d.created_at,count(c.id)::int as chunk_count
        from metaontoos_knowledge.documents d left join metaontoos_knowledge.chunks c on c.workspace_id=d.workspace_id and c.document_id=d.id
        where d.workspace_id=${scope} group by d.id,d.title,d.source_kind,d.source_ref,d.source_id,d.source_digest,d.content_hash,d.created_at
        order by d.created_at desc,d.id limit ${pageSize} offset ${(page-1)*pageSize}`) as unknown as {id:string;title:string;source_kind:'dataset'|'asset'|'file'|'http'|'manual';source_ref:string;source_id:string|null;source_digest:string|null;content_hash:string|null;created_at:string|Date;chunk_count:number}[];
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

  private document(row:{id:string;title:string;source_kind:'dataset'|'asset'|'file'|'http'|'manual';source_ref:string;source_id?:string|null;source_digest?:string|null;content_hash:string|null;created_at:string|Date;chunk_count:number}): KnowledgeDocument {
    return {id:row.id,title:row.title,sourceKind:row.source_kind,sourceRef:row.source_ref,sourceId:row.source_id??null,sourceDigest:row.source_digest??null,contentHash:row.content_hash,chunkCount:Number(row.chunk_count),createdAt:new Date(row.created_at).toISOString()};
  }

  async close(): Promise<void> {
    await this.client.end();
  }
}
