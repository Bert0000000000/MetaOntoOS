import {KernelError,type KernelStore,type KernelTransaction,type ModelDefinition,type ModelKey,type ModelRecord,type ModelRef,type ObjectRecord,type OperationRecord,type RelationRecord,type RelationScope} from '../contracts.ts';
import {identifier} from '../validation.ts';
import {relationOwnerTypeId} from '../type-keys.ts';
import {Neo4jClient,type ClientOptions,type QueryTransaction} from './client.ts';

/** All keys encode namespace/workspace plus stable domain identity, never elementId. */
export class Neo4jKernelStore implements KernelStore {
  private readonly client:Neo4jClient;private readonly namespace:string;
  constructor(options:ClientOptions&{namespace:string}){identifier(options.namespace);this.namespace=options.namespace;this.client=new Neo4jClient(options);}
  async initialize(){
    await this.client.transaction(async tx=>{await tx.query('CREATE CONSTRAINT onto_kernel_key IF NOT EXISTS FOR (n:OntoKernelEntity) REQUIRE n.key IS UNIQUE');});
  }
  async transaction<T>(workspaceId:string,write:boolean,callback:(tx:KernelTransaction)=>Promise<T>):Promise<T>{
    identifier(workspaceId);
    return this.client.transaction(async tx=>{
      const scope={namespace:this.namespace,workspaceId};
      if(write){
        // The dependent SET obtains the Neo4j exclusive node lock before any validation read.
        await tx.query(`MERGE (w:OntoKernelEntity:OntoKernelWorkspace {key:$key})
          ON CREATE SET w.namespace=$namespace,w.workspaceId=$workspaceId,w.lockVersion=0
          SET w.lockVersion=w.lockVersion+1 RETURN w.lockVersion AS version`,{...scope,key:JSON.stringify([this.namespace,workspaceId,'workspace'])});
      }
      return callback(new GraphTransaction(tx,this.namespace,workspaceId));
    });
  }
}

class GraphTransaction implements KernelTransaction {
  constructor(private readonly tx:QueryTransaction,private readonly namespace:string,private readonly workspaceId:string){}
  private key(...parts:(string|number)[]){return JSON.stringify([this.namespace,this.workspaceId,...parts]);}
  private query(statement:string,parameters:Record<string,unknown>={}){return this.tx.query(statement,{...parameters,namespace:this.namespace,workspaceId:this.workspaceId});}
  async getDataRevision():Promise<string>{
    const [row]=await this.query('OPTIONAL MATCH (w:OntoKernelWorkspace {namespace:$namespace,workspaceId:$workspaceId,key:$key}) RETURN toString(coalesce(w.lockVersion,0)) AS revision',{key:this.key('workspace')});
    if(!row||typeof row.revision!=='string'||!/^(0|[1-9][0-9]{0,19})$/.test(row.revision))throw new KernelError('STORE_PROTOCOL_FAILED','Invalid data revision');return row.revision;
  }
  async listPublishedModels():Promise<ModelRecord[]>{
    // One round trip for the whole catalog. The previous row-per-model getModel loop made the home
    // overview issue hundreds of HTTP queries per refresh; legacy revisions without a stored
    // definition still fall back to getModel so their typed-node reassembly is unchanged.
    const rows=await this.query(`MATCH (i:OntoKernelModel {namespace:$namespace,workspaceId:$workspaceId})-[:HAS_REVISION]->(r:OntoKernelModelRevision {namespace:$namespace,workspaceId:$workspaceId}) WHERE r.revision=i.currentRevision AND r.status='published' RETURN properties(r) AS r ORDER BY i.modelId,i.version LIMIT 1001`);
    if(rows.length>1000)throw new KernelError('SEMANTIC_RESPONSE_TOO_LARGE','Catalog is too large');
    const result:ModelRecord[]=[];
    for(const row of rows){
      const r=row.r;
      if(r&&typeof r.definition==='string'){
        let stored:ModelDefinition;
        try{stored=JSON.parse(r.definition);}catch{throw new KernelError('STORE_PROTOCOL_FAILED','Invalid stored definition');}
        result.push({revision:r.revision,status:r.status,digest:r.digest,definition:stored});
      }else{
        const record=await this.getModel({modelId:r?.modelId,version:r?.version});
        if(record)result.push(record);
      }
    }
    return result;
  }
 async listModels(query:{offset:number;limit:number;modelId?:string}):Promise<{items:ModelRecord[];total:number}>{
    if(!Number.isSafeInteger(query.offset)||query.offset<0||query.offset>49999950||!Number.isSafeInteger(query.limit)||query.limit<1||query.limit>50)throw new KernelError('INVALID_REQUEST','Invalid model page');
    if(query.modelId!==undefined&&(typeof query.modelId!=='string'||!query.modelId||query.modelId.length>128))throw new KernelError('INVALID_REQUEST','Invalid model filter');
    const filtered=query.modelId!==undefined;
    const match=`MATCH (i:OntoKernelModel {namespace:$namespace,workspaceId:$workspaceId})-[:HAS_REVISION]->(r:OntoKernelModelRevision {namespace:$namespace,workspaceId:$workspaceId}) WHERE r.revision=i.currentRevision`+(filtered?' AND i.modelId=$modelId':'');
    const params=filtered?{offset:query.offset,limit:query.limit,modelId:query.modelId}:{offset:query.offset,limit:query.limit};
    const [count]=await this.query(match+' RETURN count(i) AS total',params);
    if(!Number.isSafeInteger(count?.total)||count!.total<0)throw new KernelError('STORE_PROTOCOL_FAILED','Invalid model count');
    // Directory pages read the revision properties in the same row query. Calling getModel per
    // row made a 50-item page issue 50 extra HTTP queries (and, with the service's active-pointer
    // lookup, 100); legacy revisions without a stored definition still use that fallback.
    const rows=await this.query(match+' RETURN i.modelId AS modelId,i.version AS version,properties(r) AS r ORDER BY modelId,version SKIP $offset LIMIT $limit',params);
    const items:ModelRecord[]=[];
    for(const row of rows){
      const r=row.r;
      if(r&&typeof r.definition==='string'){
        let stored:ModelDefinition;
        try{stored=JSON.parse(r.definition);}catch{throw new KernelError('STORE_PROTOCOL_FAILED','Invalid stored definition');}
        items.push({revision:r.revision,status:r.status,digest:r.digest,definition:stored});
      }else{
        const modelId=typeof r?.modelId==='string'?r.modelId:row.modelId;
        const version=typeof r?.version==='string'?r.version:row.version;
        if(typeof modelId!=='string'||typeof version!=='string')throw new KernelError('STORE_PROTOCOL_FAILED','Invalid model listing row');
        const record=await this.getModel({modelId,version});
        if(!record)throw new KernelError('SEMANTIC_REVISION_CHANGED','Model changed during listing');
        items.push(record);
      }
    }
    return {items,total:count!.total};
  }
 async listEntityIds(kind:'objects'|'relations',query:ModelKey&{typeId?:string;search?:string;allVersions?:boolean;offset:number;limit:number}):Promise<{ids:string[];total:number}>{
    // Labels are selected from this closed enum; all user values remain parameters.
    const label=kind==='objects'?'OntoKernelObject':'OntoKernelRelation',revisionLabel=kind==='objects'?'OntoKernelObjectRevision':'OntoKernelRelationRevision',id=kind==='objects'?'objectId':'relationId';
    const search=kind==='objects'
      ? ' AND ($search IS NULL OR toLower(i.objectId) CONTAINS $search OR toLower(r.typeId) CONTAINS $search OR toLower(coalesce(r.valuesJson,\'\')) CONTAINS $search)'
      : ' AND ($search IS NULL OR toLower(i.relationId) CONTAINS $search OR toLower(r.typeId) CONTAINS $search)';
 // ADR 0024: a type-model owns all instances of its type across type versions, so the caller can
 // ask for every version and resolve the field set against the requested one. Library models keep
 // the version-scoped listing they had before.
 const match=`MATCH (i:${label} {namespace:$namespace,workspaceId:$workspaceId})-[:HAS_REVISION]->(r:${revisionLabel} {namespace:$namespace,workspaceId:$workspaceId}) WHERE r.revision=i.currentRevision AND r.modelId=$modelId${query.allVersions?'':' AND r.modelVersion=$version'} AND ($typeId IS NULL OR r.typeId=$typeId)`+search;
    const params={...query,typeId:query.typeId??null,search:query.search?query.search.toLowerCase():null};const [count]=await this.query(match+' RETURN count(i) AS total',params);
    // The model declares object/relation type order; the first business screen must follow it,
    // not the lexical objectId order (which starts with BOM in the demo model).
    const orderMatch=kind==='objects'
      ? 'OPTIONAL MATCH (mr:OntoKernelModelRevision {namespace:$namespace,workspaceId:$workspaceId,modelId:$modelId,version:$version,status:\'published\'})-[:HAS_OBJECT_TYPE]->(ot:OntoKernelObjectType {namespace:$namespace,workspaceId:$workspaceId,id:r.typeId})'
      : 'OPTIONAL MATCH (mr:OntoKernelModelRevision {namespace:$namespace,workspaceId:$workspaceId,modelId:$modelId,version:$version,status:\'published\'})-[:HAS_RELATION_TYPE]->(ot:OntoKernelRelationType {namespace:$namespace,workspaceId:$workspaceId,id:r.typeId})';
    const rows=await this.query(match+` ${orderMatch} RETURN i.${id} AS id ORDER BY coalesce(ot.position,999999),id SKIP $offset LIMIT $limit`,params);
    if(!Number.isSafeInteger(count?.total)||count!.total<0)throw new KernelError('STORE_PROTOCOL_FAILED','Invalid page count');return {ids:rows.map(row=>row.id),total:count!.total};
  }
  async getModel(key:ModelKey,revision?:number):Promise<ModelRecord|null>{
    const [row]=await this.query(`MATCH (i:OntoKernelModel {namespace:$namespace,workspaceId:$workspaceId,key:$key})-[:HAS_REVISION]->(r:OntoKernelModelRevision {namespace:$namespace,workspaceId:$workspaceId})
      WHERE r.revision=coalesce($revision,i.currentRevision) RETURN properties(r) AS r`,{key:this.key('model',key.modelId,key.version),revision:revision??null});
    if(!row)return null;const r=row.r;
    // Revisions written since 2026-10-30 carry the whole definition verbatim, so sections the typed
    // nodes do not model (actions, flows, bindings, rules) survive a round trip. Older revisions
    // still reassemble from nodes.
    if(typeof r.definition==='string'){
      let stored:ModelDefinition;
      try{stored=JSON.parse(r.definition);}catch{throw new KernelError('STORE_PROTOCOL_FAILED','Invalid stored definition');}
      return {revision:r.revision,status:r.status,digest:r.digest,definition:stored};
    }
    const types=await this.query(`MATCH (m:OntoKernelModelRevision {namespace:$namespace,workspaceId:$workspaceId,key:$key})-[:HAS_OBJECT_TYPE]->(t:OntoKernelObjectType {namespace:$namespace,workspaceId:$workspaceId}) RETURN properties(t) AS t ORDER BY t.position`,{key:r.key});
    const properties=await this.query(`MATCH (m:OntoKernelModelRevision {namespace:$namespace,workspaceId:$workspaceId,key:$key})-[:HAS_OBJECT_TYPE]->(t:OntoKernelObjectType {namespace:$namespace,workspaceId:$workspaceId})-[:HAS_PROPERTY]->(p:OntoKernelPropertyDefinition {namespace:$namespace,workspaceId:$workspaceId}) RETURN t.id AS typeId,properties(p) AS p ORDER BY p.position`,{key:r.key});
    const relations=await this.query(`MATCH (m:OntoKernelModelRevision {namespace:$namespace,workspaceId:$workspaceId,key:$key})-[:HAS_RELATION_TYPE]->(t:OntoKernelRelationType {namespace:$namespace,workspaceId:$workspaceId}) RETURN properties(t) AS t ORDER BY t.position`,{key:r.key});
    const roles=await this.query(`MATCH (m:OntoKernelModelRevision {namespace:$namespace,workspaceId:$workspaceId,key:$key})-[:HAS_RELATION_TYPE]->(t:OntoKernelRelationType {namespace:$namespace,workspaceId:$workspaceId})-[:HAS_ROLE]->(r:OntoKernelRoleDefinition {namespace:$namespace,workspaceId:$workspaceId}) RETURN t.id AS typeId,properties(r) AS r ORDER BY r.position`,{key:r.key});
    // Revisions written before 2026-11-16 have no relation properties; the list is then empty and
    // the definition keeps exactly its historical shape.
    const relationProperties=await this.query(`MATCH (m:OntoKernelModelRevision {namespace:$namespace,workspaceId:$workspaceId,key:$key})-[:HAS_RELATION_TYPE]->(t:OntoKernelRelationType {namespace:$namespace,workspaceId:$workspaceId})-[:HAS_PROPERTY]->(p:OntoKernelPropertyDefinition {namespace:$namespace,workspaceId:$workspaceId}) RETURN t.id AS typeId,properties(p) AS p ORDER BY p.position`,{key:r.key});
    return {revision:r.revision,status:r.status,digest:r.digest,definition:{modelId:r.modelId,version:r.version,
      objectTypes:types.map(({t})=>({id:t.id,properties:properties.filter(p=>p.typeId===t.id).map(({p})=>({id:p.id,kind:p.kind,required:p.required}))})),
      relationTypes:relations.map(({t})=>{const declared=relationProperties.filter(property=>property.typeId===t.id).map(({p})=>({id:p.id,kind:p.kind,required:p.required}));return {id:t.id,roles:roles.filter(role=>role.typeId===t.id).map(({r})=>({id:r.id,objectTypeIds:r.objectTypeIds,min:r.min,max:r.max,...(r.maxRelationsPerObject===undefined?{}:{maxRelationsPerObject:r.maxRelationsPerObject})})),...(declared.length?{properties:declared}:{})};})}};
  }
  /** Current internal drafts of one model only; the catalog-wide listing is too expensive for a head read. */
  async listInternalDrafts(modelId:string):Promise<string[]>{
    const rows=await this.query(`MATCH (i:OntoKernelModel {namespace:$namespace,workspaceId:$workspaceId})-[:HAS_REVISION]->(r:OntoKernelModelRevision {namespace:$namespace,workspaceId:$workspaceId})
      WHERE r.revision=i.currentRevision AND r.modelId=$modelId AND r.status='draft' AND r.version STARTS WITH 'auto-'
      RETURN r.version AS version ORDER BY r.version`,{modelId});
    return rows.map(row=>row.version).filter(version=>typeof version==='string');
  }
  async hasModelRevision(key:ModelKey,revision:number):Promise<boolean>{
    const [row]=await this.query('MATCH (r:OntoKernelModelRevision {namespace:$namespace,workspaceId:$workspaceId,key:$key}) RETURN count(r) AS n',{key:this.key('modelRevision',key.modelId,key.version,revision)});
    return Number(row?.n??0)>0;
  }
  async saveModel(record:ModelRecord):Promise<void>{
    const d=record.definition,modelKey=this.key('model',d.modelId,d.version),revisionKey=this.key('modelRevision',d.modelId,d.version,record.revision);
    // A published revision is immutable, and an out-of-order mirror replay must not move the model
    // pointer backwards over it. `locked` is read before the SET so a published node keeps its
    // status, digest and definition even when a draft intent for the same revision is replayed.
    await this.query(`MERGE (i:OntoKernelEntity:OntoKernelModel {key:$modelKey}) ON CREATE SET i.namespace=$namespace,i.workspaceId=$workspaceId,i.modelId=$modelId,i.version=$version
      MERGE (r:OntoKernelEntity:OntoKernelModelRevision {key:$revisionKey})
      ON CREATE SET r.namespace=$namespace,r.workspaceId=$workspaceId,r.modelId=$modelId,r.version=$version,r.revision=$revision,r.status=$status,r.digest=$digest,r.definition=$definition
      WITH i,r,r.status='published' AS locked
      SET r.namespace=$namespace,r.workspaceId=$workspaceId,r.modelId=$modelId,r.version=$version,r.revision=$revision,
          r.status=CASE WHEN locked THEN 'published' ELSE $status END,
          r.digest=CASE WHEN locked THEN r.digest ELSE $digest END,
          r.definition=CASE WHEN locked THEN r.definition ELSE $definition END
      MERGE (i)-[:HAS_REVISION]->(r)
      SET i.currentRevision=CASE WHEN i.currentRevision IS NULL OR $revision > i.currentRevision THEN $revision ELSE i.currentRevision END`,{modelKey,revisionKey,modelId:d.modelId,version:d.version,revision:record.revision,status:record.status,digest:record.digest,definition:JSON.stringify(d)});
    // Every node below merges on its stable key: an intent replay after a partial failure must be a
    // no-op, not a uniqueness violation that keeps the mirror permanently behind.
    for(const [position,type] of d.objectTypes.entries()){
      const typeKey=this.key('objectType',d.modelId,d.version,record.revision,type.id);
      await this.query(`MATCH (m:OntoKernelModelRevision {namespace:$namespace,workspaceId:$workspaceId,key:$revisionKey})
        MERGE (t:OntoKernelEntity:OntoKernelObjectType {key:$typeKey}) SET t.namespace=$namespace,t.workspaceId=$workspaceId,t.id=$id,t.position=$position
        MERGE (m)-[:HAS_OBJECT_TYPE]->(t)`,{revisionKey,typeKey,id:type.id,position});
      for(const [position,p] of type.properties.entries())await this.query(`MATCH (t:OntoKernelObjectType {namespace:$namespace,workspaceId:$workspaceId,key:$typeKey})
        MERGE (p:OntoKernelEntity:OntoKernelPropertyDefinition {key:$key}) SET p.namespace=$namespace,p.workspaceId=$workspaceId,p.id=$id,p.kind=$kind,p.required=$required,p.position=$position
        MERGE (t)-[:HAS_PROPERTY]->(p)`,{typeKey,key:this.key('property',d.modelId,d.version,record.revision,type.id,p.id),id:p.id,kind:p.kind,required:p.required,position});
    }
    for(const [position,type] of d.relationTypes.entries()){
      const typeKey=this.key('relationType',d.modelId,d.version,record.revision,type.id);
      await this.query(`MATCH (m:OntoKernelModelRevision {namespace:$namespace,workspaceId:$workspaceId,key:$revisionKey})
        MERGE (t:OntoKernelEntity:OntoKernelRelationType {key:$typeKey}) SET t.namespace=$namespace,t.workspaceId=$workspaceId,t.id=$id,t.position=$position
        MERGE (m)-[:HAS_RELATION_TYPE]->(t)`,{revisionKey,typeKey,id:type.id,position});
      // Relation properties live on the association type. A distinct key prefix keeps them from
      // colliding with an object property that happens to share the same type id and property id.
      for(const [position,p] of (type.properties??[]).entries())await this.query(`MATCH (t:OntoKernelRelationType {namespace:$namespace,workspaceId:$workspaceId,key:$typeKey})
        MERGE (p:OntoKernelEntity:OntoKernelPropertyDefinition {key:$key}) SET p.namespace=$namespace,p.workspaceId=$workspaceId,p.id=$id,p.kind=$kind,p.required=$required,p.position=$position
        MERGE (t)-[:HAS_PROPERTY]->(p)`,{typeKey,key:this.key('relationProperty',d.modelId,d.version,record.revision,type.id,p.id),id:p.id,kind:p.kind,required:p.required,position});
      for(const [position,role] of type.roles.entries()){
        const roleKey=this.key('role',d.modelId,d.version,record.revision,type.id,role.id);
        await this.query(`MATCH (t:OntoKernelRelationType {namespace:$namespace,workspaceId:$workspaceId,key:$typeKey})
          MERGE (r:OntoKernelEntity:OntoKernelRoleDefinition {key:$roleKey}) SET r.namespace=$namespace,r.workspaceId=$workspaceId,r.id=$id,r.objectTypeIds=$objectTypeIds,r.min=$min,r.max=$max,r.maxRelationsPerObject=$limit,r.position=$position
          MERGE (t)-[:HAS_ROLE]->(r)`,{typeKey,roleKey,...role,limit:role.maxRelationsPerObject??null,position});
        for(const id of role.objectTypeIds)await this.query(`MATCH (r:OntoKernelRoleDefinition {namespace:$namespace,workspaceId:$workspaceId,key:$roleKey}), (t:OntoKernelObjectType {namespace:$namespace,workspaceId:$workspaceId,key:$typeKey}) MERGE (r)-[:ALLOWS_TYPE]->(t)`,{roleKey,typeKey:this.key('objectType',d.modelId,d.version,record.revision,id)});
      }
    }
  }
  async getActiveModel(modelId:string):Promise<ModelRef|null>{
    const [row]=await this.query('MATCH (a:OntoKernelActiveModel {namespace:$namespace,workspaceId:$workspaceId,key:$key}) RETURN a.modelId AS modelId,a.version AS version,a.digest AS digest',{key:this.key('activeModel',modelId)});return row as ModelRef??null;
  }
  async listActiveModels():Promise<ModelRef[]>{
    const rows=await this.query('MATCH (a:OntoKernelActiveModel {namespace:$namespace,workspaceId:$workspaceId}) RETURN a.modelId AS modelId,a.version AS version,a.digest AS digest ORDER BY modelId');
    return rows.map(row=>({modelId:row.modelId,version:row.version,digest:row.digest}));
  }
  async setActiveModel(ref:ModelRef):Promise<void>{
    await this.query(`MERGE (a:OntoKernelEntity:OntoKernelActiveModel {key:$key}) ON CREATE SET a.namespace=$namespace,a.workspaceId=$workspaceId
      SET a.modelId=$modelId,a.version=$version,a.digest=$digest`,{key:this.key('activeModel',ref.modelId),...ref});
  }
  private object(r:any):ObjectRecord {return {objectId:r.objectId,revision:r.revision,typeId:r.typeId,model:{modelId:r.modelId,version:r.modelVersion,digest:r.modelDigest},values:JSON.parse(r.valuesJson),...(r.sourceJson?{source:JSON.parse(r.sourceJson)}:{})};}
  async getObject(objectId:string,revision?:number,typeId?:string):Promise<ObjectRecord|null>{
    if(typeId!==undefined){
      identifier(typeId);
      const [row]=await this.query(`MATCH (i:OntoKernelObject {namespace:$namespace,workspaceId:$workspaceId,key:$key})-[:HAS_REVISION]->(r:OntoKernelObjectRevision {namespace:$namespace,workspaceId:$workspaceId})
        WHERE r.revision=coalesce($revision,i.currentRevision) RETURN properties(r) AS r`,{key:this.key('object',typeId,objectId),revision:revision??null});
      return row?this.object(row.r):null;
    }
    const rows=await this.query(`MATCH (i:OntoKernelObject {namespace:$namespace,workspaceId:$workspaceId,objectId:$objectId})-[:HAS_REVISION]->(r:OntoKernelObjectRevision {namespace:$namespace,workspaceId:$workspaceId})
      WHERE r.revision=coalesce($revision,i.currentRevision) RETURN properties(r) AS r`,{objectId,revision:revision??null});
    if(rows.length>1)throw new KernelError('OBJECT_ID_AMBIGUOUS','Object id exists in multiple types');
    return rows[0]?this.object(rows[0].r):null;
  }
  async getObjectCandidates(objectId:string):Promise<ObjectRecord[]>{
    const rows=await this.query(`MATCH (i:OntoKernelObject {namespace:$namespace,workspaceId:$workspaceId,objectId:$objectId})-[:HAS_REVISION]->(r:OntoKernelObjectRevision {namespace:$namespace,workspaceId:$workspaceId})
      WHERE r.revision=i.currentRevision RETURN properties(r) AS r ORDER BY r.typeId`,{objectId});
    return rows.map(row=>this.object(row.r));
  }
  async getObjects(objectIds:string[],typeId?:string):Promise<ObjectRecord[]>{
    if(objectIds.length>2000)throw new KernelError('MAPPING_INPUT_TOO_LARGE','Batch too large');
    if(typeId!==undefined){
      identifier(typeId);
      const rows=await this.query(`UNWIND $keys AS key MATCH (i:OntoKernelObject {namespace:$namespace,workspaceId:$workspaceId,key:key})-[:HAS_REVISION]->(r:OntoKernelObjectRevision {namespace:$namespace,workspaceId:$workspaceId}) WHERE r.revision=i.currentRevision RETURN properties(r) AS r`,{keys:objectIds.map(id=>this.key('object',typeId,id))});
      return rows.map(row=>this.object(row.r));
    }
    const rows=await this.query(`UNWIND $objectIds AS objectId MATCH (i:OntoKernelObject {namespace:$namespace,workspaceId:$workspaceId,objectId:objectId})-[:HAS_REVISION]->(r:OntoKernelObjectRevision {namespace:$namespace,workspaceId:$workspaceId}) WHERE r.revision=i.currentRevision RETURN properties(r) AS r` ,{objectIds});
    return rows.map(row=>this.object(row.r));
  }
  /**
   * History is read from the immutable revision nodes only; `getObject` keeps its current-revision
   * semantics. The limit is enforced before the query so a caller cannot request an unbounded scan.
   */
  async objectRevisionIds(objectId:string,limit:number,typeId?:string):Promise<number[]>{
    identifier(objectId);
    if(!Number.isSafeInteger(limit)||limit<1||limit>50)throw new KernelError('INVALID_REQUEST','Invalid history limit');
    if(typeId!==undefined){
      identifier(typeId);
      const rows=await this.query(`MATCH (i:OntoKernelObject {namespace:$namespace,workspaceId:$workspaceId,key:$key})-[:HAS_REVISION]->(r:OntoKernelObjectRevision {namespace:$namespace,workspaceId:$workspaceId}) RETURN r.revision AS revision ORDER BY r.revision DESC LIMIT $limit`,{key:this.key('object',typeId,objectId),limit});
      return rows.map(row=>{
        if(!Number.isSafeInteger(row.revision)||row.revision<1)throw new KernelError('STORE_PROTOCOL_FAILED','Invalid object revision');
        return row.revision as number;
      });
    }
    const rows=await this.query(`MATCH (i:OntoKernelObject {namespace:$namespace,workspaceId:$workspaceId,objectId:$objectId}) OPTIONAL MATCH (i)-[:HAS_REVISION]->(r:OntoKernelObjectRevision {namespace:$namespace,workspaceId:$workspaceId}) RETURN i.key AS container, collect(r.revision) AS revisions`,{objectId});
    if(rows.length>1)throw new KernelError('OBJECT_ID_AMBIGUOUS','Object id exists in multiple types');
    const revisions=((rows[0]?.revisions??[]) as unknown[]).filter(value=>typeof value==='number').sort((a,b)=>(b as number)-(a as number)).slice(0,limit) as number[];
    if(rows.length===1&&revisions.length===0&&Number(rows[0].revisions?.length??0)>0)throw new KernelError('STORE_PROTOCOL_FAILED','Invalid object revision');
    return revisions;
  }
  async appendObject(record:ObjectRecord):Promise<void>{return this.appendObjects([record]);}
  async appendObjects(records:ObjectRecord[]):Promise<void>{
    if(records.length>2000)throw new KernelError('MAPPING_INPUT_TOO_LARGE','Batch too large');
    if(!records.length)return;
    const rows=records.map(record=>{
      identifier(record.typeId);
      return {key:this.key('object',record.typeId,record.objectId),revisionKey:this.key('objectRevision',record.typeId,record.objectId,record.revision),objectId:record.objectId,revision:record.revision,typeId:record.typeId,modelId:record.model.modelId,modelVersion:record.model.version,modelDigest:record.model.digest,valuesJson:JSON.stringify(record.values),sourceJson:record.source?JSON.stringify(record.source):null};
    });
    const [result]=await this.query(`UNWIND $rows AS row
      MATCH (m:OntoKernelModelRevision {namespace:$namespace,workspaceId:$workspaceId,modelId:row.modelId,version:row.modelVersion,digest:row.modelDigest,status:'published'})-[:HAS_OBJECT_TYPE]->(t:OntoKernelObjectType {namespace:$namespace,workspaceId:$workspaceId,id:row.typeId})
      MERGE (i:OntoKernelEntity:OntoKernelObject {key:row.key}) ON CREATE SET i.namespace=$namespace,i.workspaceId=$workspaceId,i.objectId=row.objectId,i.typeId=row.typeId
      WITH row,m,t,i WHERE i.namespace=$namespace AND i.workspaceId=$workspaceId AND i.objectId=row.objectId AND i.typeId=row.typeId
      CREATE (r:OntoKernelEntity:OntoKernelObjectRevision {key:row.revisionKey,namespace:$namespace,workspaceId:$workspaceId,objectId:row.objectId,revision:row.revision,typeId:row.typeId,modelId:row.modelId,modelVersion:row.modelVersion,modelDigest:row.modelDigest,valuesJson:row.valuesJson,sourceJson:row.sourceJson})
      CREATE (i)-[:HAS_REVISION]->(r) CREATE (r)-[:INSTANCE_OF]->(t) CREATE (r)-[:USES_MODEL]->(m) SET i.currentRevision=row.revision RETURN count(r) AS written`,{rows});
    if(result?.written!==records.length)throw new KernelError('STORE_PROTOCOL_FAILED','Incomplete batch');
  }
  private relation(row:{r:any;participants:any[]}):RelationRecord {
    const r=row.r,values=typeof r.valuesJson==='string'?JSON.parse(r.valuesJson) as Record<string,string|number|boolean>:undefined;
    return {relationId:r.relationId,revision:r.revision,typeId:r.typeId,model:{modelId:r.modelId,version:r.modelVersion,digest:r.modelDigest},...(values&&Object.keys(values).length?{values}:{}),authority:{kind:r.authorityKind},participants:row.participants};
  }
  private async relations(filter:{key?:string;relationId?:string;ownerTypeId?:string},revision?:number):Promise<RelationRecord[]>{
    const rows=await this.query(`MATCH (i:OntoKernelRelation {namespace:$namespace,workspaceId:$workspaceId})-[:HAS_REVISION]->(r:OntoKernelRelationRevision {namespace:$namespace,workspaceId:$workspaceId})
      WHERE ($key IS NULL OR i.key=$key) AND ($relationId IS NULL OR i.relationId=$relationId) AND ($ownerTypeId IS NULL OR i.ownerTypeId=$ownerTypeId) AND r.revision=coalesce($revision,i.currentRevision)
      OPTIONAL MATCH (r)-[p:PARTICIPANT]->(o:OntoKernelObjectRevision {namespace:$namespace,workspaceId:$workspaceId})
      WITH r,p,o ORDER BY p.position
      RETURN properties(r) AS r,collect(CASE WHEN p IS NULL THEN null ELSE {roleId:p.roleId,objectId:o.objectId,objectRevision:p.objectRevision} END) AS participants`,{key:filter.key??null,relationId:filter.relationId??null,ownerTypeId:filter.ownerTypeId??null,revision:revision??null});return rows.map(row=>this.relation(row as {r:any;participants:any[]}));
  }
  async getRelation(relationId:string,revision?:number,ownerTypeId?:string):Promise<RelationRecord|null>{
    if(ownerTypeId!==undefined){
      identifier(ownerTypeId);
      return (await this.relations({key:this.key('relation',ownerTypeId,relationId)},revision))[0]??null;
    }
    const rows=await this.relations({relationId},revision);
    if(rows.length>1)throw new KernelError('RELATION_ID_AMBIGUOUS','Relation id exists in multiple owner types');
    return rows[0]??null;
  }
  async listRelations(ownerTypeId?:string):Promise<RelationRecord[]>{
    if(ownerTypeId!==undefined)identifier(ownerTypeId);
    return this.relations(ownerTypeId===undefined?{}:{ownerTypeId});
  }
  /** Compatibility for adapters calling the store directly without a resolved model scope. */
  private async derivedRelationOwner(record:RelationRecord):Promise<string>{
    const [row]=await this.query(`MATCH (r:OntoKernelModelRevision {namespace:$namespace,workspaceId:$workspaceId,modelId:$modelId,version:$modelVersion,digest:$modelDigest,status:'published'}) RETURN r.definition AS definition`,{modelId:record.model.modelId,modelVersion:record.model.version,modelDigest:record.model.digest});
    if(typeof row?.definition==='string'){
      try{
        const definition=JSON.parse(row.definition) as ModelDefinition;
        const type=definition.relationTypes?.find(item=>item.id===record.typeId);
        if(type)return relationOwnerTypeId(type);
      }catch{/* a malformed mirror cannot supply an ownership scope */ }
    }
    throw new KernelError('RELATION_OWNER_REQUIRED','Relation owner type is unavailable');
  }
  async appendRelation(record:RelationRecord,scope?:RelationScope):Promise<void>{
    const ownerTypeId=scope?.ownerTypeId??await this.derivedRelationOwner(record);
    identifier(ownerTypeId);
    const relationKey=this.key('relation',ownerTypeId,record.relationId),revisionKey=this.key('relationRevision',ownerTypeId,record.relationId,record.revision);
    await this.query(`MATCH (m:OntoKernelModelRevision {namespace:$namespace,workspaceId:$workspaceId,modelId:$modelId,version:$modelVersion,digest:$modelDigest,status:'published'})-[:HAS_RELATION_TYPE]->(t:OntoKernelRelationType {namespace:$namespace,workspaceId:$workspaceId,id:$typeId})
      MERGE (i:OntoKernelEntity:OntoKernelRelation {key:$relationKey}) ON CREATE SET i.namespace=$namespace,i.workspaceId=$workspaceId,i.relationId=$relationId,i.ownerTypeId=$ownerTypeId
      CREATE (r:OntoKernelEntity:OntoKernelRelationRevision {key:$revisionKey,namespace:$namespace,workspaceId:$workspaceId,relationId:$relationId,ownerTypeId:$ownerTypeId,revision:$revision,typeId:$typeId,modelId:$modelId,modelVersion:$modelVersion,modelDigest:$modelDigest,authorityKind:$authorityKind,valuesJson:$valuesJson})
      CREATE (i)-[:HAS_REVISION]->(r) CREATE (r)-[:INSTANCE_OF]->(t) CREATE (r)-[:USES_MODEL]->(m) SET i.currentRevision=$revision`,{
      relationKey,revisionKey,relationId:record.relationId,ownerTypeId,revision:record.revision,typeId:record.typeId,modelId:record.model.modelId,modelVersion:record.model.version,modelDigest:record.model.digest,authorityKind:record.authority.kind,valuesJson:record.values&&Object.keys(record.values).length?JSON.stringify(record.values):null});
    for(const [position,p] of record.participants.entries()){
      let objectKey:string|undefined;
      if(scope?.participantTypeIds?.[position]!==undefined){
        identifier(scope.participantTypeIds[position]!);
        objectKey=this.key('objectRevision',scope.participantTypeIds[position]!,p.objectId,p.objectRevision);
      }else{
        const candidates=await this.query(`MATCH (o:OntoKernelObjectRevision {namespace:$namespace,workspaceId:$workspaceId,objectId:$objectId,revision:$objectRevision}) RETURN o.key AS key`,{objectId:p.objectId,objectRevision:p.objectRevision});
        if(candidates.length>1)throw new KernelError('OBJECT_ID_AMBIGUOUS','Relation participant id exists in multiple types');
        if(!candidates.length)throw new KernelError('OBJECT_NOT_FOUND','Relation participant revision was not found');
        objectKey=candidates[0]!.key as string;
      }
      await this.query(`MATCH (r:OntoKernelRelationRevision {namespace:$namespace,workspaceId:$workspaceId,key:$revisionKey}), (o:OntoKernelObjectRevision {namespace:$namespace,workspaceId:$workspaceId,key:$objectKey})
        CREATE (r)-[:PARTICIPANT {roleId:$roleId,objectRevision:$objectRevision,position:$position}]->(o)`,{revisionKey,objectKey,...p,position});
    }
  }
  async appendRelations(records:RelationRecord[],scopes?:RelationScope[]):Promise<void>{
    if(records.length>2000)throw new KernelError('MAPPING_INPUT_TOO_LARGE','Batch too large');
    for(const [index,record] of records.entries())await this.appendRelation(record,scopes?.[index]);
  }
  async getOperation(operationId:string):Promise<OperationRecord|null>{
    const [row]=await this.query(`MATCH (o:OntoKernelOperation {namespace:$namespace,workspaceId:$workspaceId,key:$key}) RETURN o.operationId AS operationId,o.principalId AS principalId,o.digest AS digest,o.resultJson AS resultJson`,{key:this.key('operation',operationId)});
    return row?{operationId:row.operationId,principalId:row.principalId,digest:row.digest,result:JSON.parse(row.resultJson)}:null;
  }
  async saveOperation(record:OperationRecord):Promise<void>{
    await this.query(`CREATE (o:OntoKernelEntity:OntoKernelOperation {namespace:$namespace,workspaceId:$workspaceId,key:$key,operationId:$operationId,principalId:$principalId,digest:$digest,resultJson:$resultJson})`,{key:this.key('operation',record.operationId),operationId:record.operationId,principalId:record.principalId,digest:record.digest,resultJson:JSON.stringify(record.result)});
  }
}
