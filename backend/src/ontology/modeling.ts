import { createHmac, timingSafeEqual } from 'node:crypto';
import type { OntologyModel, OntologySnapshot } from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import { definitionCollections,type ModelingCommand,type PublicationTarget,type PublicationCheck,type DataPreviewRequest,type DataPreviewResult,type SourcePreview } from '../../../frontend/packages/workbench/src/contracts/ontology-modeling.ts';
import { isRecord,records,modelDiff,semanticConsumers,definitionDependencies,assertNoNewDeprecatedReferences } from '../../../frontend/packages/workbench/src/services/modeling-helpers.ts';
import {DRAFT_SEMANTIC_VERSION,formalObjectReleases,objectDraftSnapshot,objectSnapshotValidationModel,validPublicationVersion} from '../../../frontend/packages/workbench/src/services/object-publication.ts';
import { validateOntologyModel,checkTransition,propertyDependencies } from '../../../frontend/packages/workbench/src/services/ontology-service.ts';
import { DomainError,validateModel } from './domain.ts';
import {emptyObjectSnapshot,freezeObjectSemantics,metricInputPinErrors,objectRelease,objectSemanticErrors,ownsDefinition,restoreObjectDraft} from './object-publication.ts';
interface ModelingContext {secret:string;workspaceId:string;now?:string}
const text=(v:unknown):v is string=>typeof v==='string'&&!!v.trim();
function required(value:unknown,label:string):asserts value is string{if(!text(value)||value!==value.trim()) throw new DomainError(`${label}必填且不能有首尾空白。`);}
function record(value:unknown,label:string):asserts value is Record<string,unknown>{if(!isRecord(value)) throw new DomainError(`${label}格式无效。`);}
export function canonical(value:unknown):unknown {return Array.isArray(value)?value.map(canonical):isRecord(value)?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)])):value;}
function token(s:OntologySnapshot,target:PublicationTarget,context:ModelingContext):string{return createHmac('sha256',context.secret).update(JSON.stringify(canonical({workspace:context.workspaceId,revision:s.revision,model:s.model,target}))).digest('hex');}
function targetShape(value:unknown):asserts value is PublicationTarget{
  record(value,'核对目标');
  if(value.kind==='object'||value.kind==='restore-object'){required(value.objectId,'本体对象标识');if(value.kind==='restore-object')required(value.version,'恢复版本');return;}
  if(value.kind==='semantic'){required(value.id,'语义标识');return;}if(value.kind==='restore'){required(value.version,'恢复版本');return;}if(value.kind!=='model')throw new DomainError('核对目标无效。');
}
/** Supplied lists replace membership; retained entries keep unedited extension keys. */
function mergeExtensions(before:unknown,patch:unknown,field=''):unknown{
  if(isRecord(before)&&isRecord(patch)) return Object.fromEntries([...new Set([...Object.keys(before),...Object.keys(patch)])].map(k=>[k,Object.hasOwn(patch,k)?mergeExtensions(before[k],patch[k],k):structuredClone(before[k])]));
  if(Array.isArray(before)&&Array.isArray(patch)){
    const identity=(value:unknown):string|undefined=>{
      if(!isRecord(value)) return undefined;
      if(field==='semanticRefs'||field==='inputConcepts') return typeof value.semanticId==='string'&&typeof value.version==='string'?JSON.stringify([value.semanticId,value.version]):undefined;
      for(const key of ['id','propertyId','name','value']) if(typeof value[key]==='string') return `${key}:${value[key]}`;return undefined;
    };
    return patch.map(value=>{const key=identity(value);return key===undefined?structuredClone(value):mergeExtensions(before.find(old=>identity(old)===key),value,field);});
  }
  return structuredClone(patch);
}
function semanticShape(value:Record<string,unknown>):void{
  for(const key of ['name','key','definition','scope','changeNote']) if(typeof value[key]!=='string') throw new DomainError(`语义 ${key} 格式无效。`);
  if(!['concept','term','unit','enum','time','metric'].includes(String(value.kind))) throw new DomainError('语义类型无效。');
  record(value.settings,'语义专属口径');
  if(value.synonyms!==undefined&&(!Array.isArray(value.synonyms)||value.synonyms.some(s=>typeof s!=='string'))) throw new DomainError('同义词格式无效。');
  if(value.source!==undefined){record(value.source,'语义依据');for(const key of ['title','version','location','excerpt']) if(typeof value.source[key]!=='string') throw new DomainError('语义依据格式无效。');if(typeof value.source.available!=='boolean') throw new DomainError('依据可用状态无效。');}
  if(value.mappings!==undefined&&(!Array.isArray(value.mappings)||value.mappings.some(m=>!isRecord(m)||typeof m.id!=='string'||typeof m.sourceTerm!=='string'))) throw new DomainError('语义来源映射格式无效。');
  const pinErrors=metricInputPinErrors(value);if(pinErrors.length)throw new DomainError(pinErrors.join('\n'));
}
function validateRestoration(before:OntologyModel,restored:OntologyModel,objectId:string):void{
  validateModel(restored);
  // Check current external consumers before substituting the owned draft. Merely
  // validating restored IDs misses a property's business-key compatibility.
  const external={...before,working:Object.fromEntries(definitionCollections.map(collection=>[collection,before.working[collection].filter(item=>!ownsDefinition(collection,item,objectId))]))} as OntologyModel;
  const current=before.working.objects.find(object=>object.id===objectId),next=restored.working.objects.find(object=>object.id===objectId);
  for(const property of current?.properties??[]){
    const replacement=next?.properties.find(item=>item.id===property.id);
    if(!replacement||replacement.key!==property.key){
      const dependencies=propertyDependencies(external,objectId,property.id);
      if(dependencies.length)throw new DomainError(`属性“${property.name}”仍有其他本体的当前依赖，不能删除或修改编码：\n${dependencies.join('\n')}`);
    }
  }
  for(const collection of definitionCollections)if(collection!=='objects')for(const item of before.working[collection])if(ownsDefinition(collection,item,objectId)&&!restored.working[collection].some(next=>next.id===item.id)){
    const dependencies=definitionDependencies(external,collection,String(item.id));
    if(dependencies.length)throw new DomainError(`定义“${item.name}”仍有其他本体的当前依赖：\n${dependencies.map(dependency=>`${dependency.name}：${dependency.message}`).join('\n')}`);
  }
  // Owned consumers are replaced together. Keep the immutable-history and
  // deprecated-pin checks without treating those replaced consumers as live.
  checkTransition(canonical({...before,working:restored.working}) as OntologyModel,canonical(restored) as OntologyModel);
  assertNoNewDeprecatedReferences(before,restored);
}
export function checkPublication(snapshot:OntologySnapshot,target:PublicationTarget,context:ModelingContext):PublicationCheck{
  targetShape(target);
  const model=snapshot.model,errors:PublicationCheck['errors']=[],warnings:PublicationCheck['warnings']=[];
  let impacts:PublicationCheck['impacts']=[],diff:PublicationCheck['diff']=[],breaking=false;
  const issue=(message:string,path='model')=>errors.push({code:'PUBLICATION_INVALID',path,message});
  if(target.kind!=='object'&&target.kind!=='restore-object'){
    errors.push({code:'LEGACY_PUBLICATION_DISABLED',path:'target',message:'发布与恢复须选择单个本体对象；语义仅随本体发布，原模型整体历史只读。'});
  }else{
    const current=objectDraftSnapshot(model,target.objectId),latest=formalObjectReleases(model,target.objectId).at(-1);
    if(target.kind==='restore-object'){
      const release=objectRelease(model,target.objectId,target.version);
      if(!release||release.deleted)issue('本体对象的非删除正式版本不存在；整体或迁入历史不能恢复。','release');
      else{
        const restored=restoreObjectDraft(model,release);
        diff=modelDiff(current,objectDraftSnapshot(restored,target.objectId),'working');
        try{validateRestoration(model,restored,target.objectId);}catch(error){issue((error as Error).message,'restore');}
        impacts.push({collection:'objects',id:target.objectId,name:release.objectName||target.objectId,message:'仅恢复该本体的对象、所属定义及起点关系到草稿。'});
        breaking=diff.length>0;
      }
    }else{
      const selected=current??emptyObjectSnapshot();
      if(!current&&(!latest||latest.deleted))issue('本体对象草稿不存在，且没有待发布删除的正式版本。','object');
      if(current){
        for(const error of validateOntologyModel(objectSnapshotValidationModel(model,current)))issue(error);
        for(const reference of current.references)if(!model.working.objects.some(object=>object.id===reference.id))issue(`所引用对象 ${reference.name} 的草稿不存在。`,'references');
        for(const error of objectSemanticErrors(model,current))issue(error,'semantics');
      }
      diff=modelDiff(latest?.snapshot,selected,'working');
      for(const binding of selected.bindings){const source=records(model.sources).find(source=>source.id===binding.sourceId);if(source?.status!=='available')issue(`绑定 ${binding.name} 的来源不可用。`,'bindings');}
      breaking=!!latest&&diff.length>0;
      impacts.push({collection:'objects',id:target.objectId,name:current?.objects[0]?.name||latest?.objectName||target.objectId,message:current?'本次发布仅固定该本体、所属定义及所引语义。':'发布该本体的删除版本；旧正式历史保留。'});
      if(selected.valueRules.length>1) warnings.push({code:'RULE_REVIEW',path:'valueRules',message:'请人工核对多条取值规则的优先序与条件；系统不执行表达式。'});
      for(const collection of ['rules','identityRules','valueRules'] as const){
        const rules=selected[collection];
        for(let i=0;i<rules.length;i++) for(let j=i+1;j<rules.length;j++){
          const a=rules[i]!,b=rules[j]!;
          const props=(r:Record<string,unknown>)=>collection==='valueRules'?[r.propertyId]:Array.isArray(r.propertyIds)?r.propertyIds:Array.isArray(r.keys)?r.keys:[];
          if(a.objectId===b.objectId&&props(a).some(p=>props(b).includes(p))&&(collection!=='rules'||a.priority===b.priority)) warnings.push({code:'RULE_OVERLAP',path:`${collection}.${a.id}`,message:`“${a.name}”与“${b.name}”作用于相同属性，需核对条件、优先序及例外；系统不推断表达式互斥。`});
        }
      }
    }
  }
  return {target:structuredClone(target),revision:snapshot.revision,reviewToken:token(snapshot,target,context),errors,warnings,impacts,diff,breaking,canPublish:!errors.length};
}
function reviewed(s:OntologySnapshot,c:Record<string,unknown>,target:PublicationTarget,ctx:ModelingContext):void{
  const check=checkPublication(s,target,ctx);
  if(typeof c.reviewToken!=='string'||!/^[a-f0-9]{64}$/.test(c.reviewToken)||!timingSafeEqual(Buffer.from(c.reviewToken),Buffer.from(check.reviewToken))) throw new DomainError('核对凭据已过期，请按当前修订重新核对。',409,'REVIEW_STALE');
  if(check.errors.length) throw new DomainError(check.errors.map(e=>e.message).join('\n'));
  if(check.breaking&&c.acknowledgeBreaking!==true) throw new DomainError('兼容性变化需要明确确认。');
}
/** Called only under workspace lock after expected-revision validation. No IO or execution. */
export function applyModelingCommand(snapshot:OntologySnapshot,command:ModelingCommand,context:ModelingContext):OntologyModel{
  record(command,'建模命令');const c=command as unknown as Record<string,unknown>,before=snapshot.model,model=structuredClone(before),now=context.now??new Date().toISOString();
  switch(c.type){
    case 'save-definition':case 'delete-definition':{
      if(!definitionCollections.includes(c.collection as never)) throw new DomainError('定义集合无效。');
      const key=c.collection as typeof definitionCollections[number],items=model.working[key] as Record<string,unknown>[];
      if(c.type==='save-definition'){
        record(c.definition,'定义');const definition=c.definition;required(definition.id,'定义标识');const index=items.findIndex(i=>i.id===definition.id);
        const next=mergeExtensions(index<0?{}:items[index],definition) as Record<string,unknown>;
        // This typed union is an atomic annotation. Recursive extension merging
        // would retain a prior amount.propertyId or assignment.value on branch changes.
        if(key==='actions'&&Object.hasOwn(definition,'execution'))next.execution=structuredClone(definition.execution);
        if(index<0) items.push(next);else items[index]=next;
      }else{
        required(c.id,'定义标识');const index=items.findIndex(i=>i.id===c.id);if(index<0) throw new DomainError('定义不存在。',404,'NOT_FOUND');
        // File-backed bindings are owned by the object and disappear with it.
        // External mappings and other business definitions remain explicit dependencies.
        if(key==='objects'){
          const sources=Array.isArray((model as any).sources)?(model as any).sources:[];
          const fileSources=new Set(sources.filter((source:any)=>source.mode==='file').map((source:any)=>source.id));
          model.working.bindings=model.working.bindings.filter(binding=>!(binding.objectId===c.id&&((binding as any).assetRef?.provider==='local-file'||fileSources.has(binding.sourceId))));
          const used=new Set(model.working.bindings.map(binding=>binding.sourceId));
          for(const release of model.releases as any[])for(const binding of release.snapshot?.bindings??[])if(typeof binding?.sourceId==='string')used.add(binding.sourceId);
          (model as any).sources=sources.filter((source:any)=>source.mode!=='file'||used.has(source.id));
        }
        const deps=definitionDependencies(key==='objects'?model:before,key,c.id);if(deps.length) throw new DomainError(`仍有依赖，不能删除：${deps.map(d=>`${d.name}：${d.message}`).join('\n')}`);
        items.splice(index,1);
      }
      break;
    }
    case 'save-semantic':{
      required(c.id,'语义标识');record(c.draft,'语义草稿');
      let owner:OntologyModel['working']['objects'][number]|undefined;
      if(c.objectId!==undefined){required(c.objectId,'本体对象标识');owner=model.working.objects.find(object=>object.id===c.objectId);if(!owner)throw new DomainError('本体对象草稿不存在。',404,'NOT_FOUND');}
      let item=model.semantics.items.find(i=>i.id===c.id);if(!item){item={id:c.id,versions:[],draft:null,deprecated:false};model.semantics.items.push(item);}
      // Merge hidden extension keys with the prior draft or latest fixed version.
      item.draft=mergeExtensions(isRecord(item.draft)?item.draft:item.versions.at(-1)?.snapshot??{},c.draft) as Record<string,unknown>;
      semanticShape(item.draft);
      if(owner){
        const matches=owner.semanticRefs.filter(reference=>reference.semanticId===c.id);
        const pin={...(matches.find(reference=>reference.version===DRAFT_SEMANTIC_VERSION)??matches[0]??{}),semanticId:c.id,version:DRAFT_SEMANTIC_VERSION};
        const first=owner.semanticRefs.findIndex(reference=>reference.semanticId===c.id);
        owner.semanticRefs=owner.semanticRefs.filter(reference=>reference.semanticId!==c.id);owner.semanticRefs.splice(first<0?owner.semanticRefs.length:first,0,pin);
        for(const property of owner.properties)for(const field of ['semanticId','unitSemanticId','enumSemanticId'])if(property[field]===c.id)property[`${field}Version`]=DRAFT_SEMANTIC_VERSION;
      }
      break;
    }
    case 'delete-semantic':case 'set-semantic-deprecated':{
      required(c.id,'语义标识');const item=model.semantics.items.find(i=>i.id===c.id);if(!item) throw new DomainError('语义不存在。',404,'NOT_FOUND');
      if(c.type==='set-semantic-deprecated'){if(typeof c.deprecated!=='boolean') throw new DomainError('停用状态无效。');item.deprecated=c.deprecated;}
      else if(item.versions.length) item.draft=null;else{const deps=semanticConsumers(before,c.id);if(deps.length) throw new DomainError('语义仍有依赖。');model.semantics.items=model.semantics.items.filter(i=>i.id!==c.id);}
      break;
    }
    case 'publish-semantic':case 'publish-model':case 'restore-release':throw new DomainError('请按单个本体对象发布或恢复；语义仅随本体发布，旧模型整体历史只读。',422,'LEGACY_PUBLICATION_DISABLED');
    case 'publish-object':{
      required(c.objectId,'本体对象标识');
      required(c.version,'发布版本');required(c.scope,'生效范围');required(c.changeNote,'变更说明');
      if(!validPublicationVersion(c.version))throw new DomainError('发布版本只能使用数字版本编码，例如 1.0 或 1.0.0；不含 v 前缀、空格或其他文字。');
      reviewed(snapshot,c,{kind:'object',objectId:c.objectId},context);
      if(model.releases.some(release=>release.objectId===c.objectId&&release.version===c.version))throw new DomainError('该本体的发布版本已存在，版本必须唯一。');
      const owner=model.working.objects.find(object=>object.id===c.objectId),prior=formalObjectReleases(model,c.objectId).at(-1);
      const fixed=owner?freezeObjectSemantics(model,c.objectId,c.version,now):emptyObjectSnapshot();
      model.releases.push({objectId:c.objectId,objectName:owner?.name||prior!.objectName||c.objectId,objectKey:owner?.key||prior!.objectKey||c.objectId,version:c.version,snapshot:fixed,scope:c.scope,note:c.changeNote,publishedAt:now,publication:'formal',simulated:false,...(!owner?{deleted:true}:{})});
      validateModel(model);return model;
    }
    case 'restore-object-release':{
      required(c.objectId,'本体对象标识');required(c.version,'恢复版本');reviewed(snapshot,c,{kind:'restore-object',objectId:c.objectId,version:c.version},context);
      const restored=restoreObjectDraft(model,objectRelease(model,c.objectId,c.version)!);validateRestoration(before,restored,c.objectId);return restored;
    }
    default:throw new DomainError('建模命令类型无效。');
  }
  validateModel(model);
  try{checkTransition(canonical(before) as OntologyModel,canonical(model) as OntologyModel);assertNoNewDeprecatedReferences(before,model);}catch(e){throw new DomainError((e as Error).message);}
  return model;
}
export function previewData(snapshot:OntologySnapshot,request:DataPreviewRequest,_context?:ModelingContext):DataPreviewResult{
  record(request,'预览请求');required(request.objectId,'对象标识');
  if(request.mode!==undefined&&!['published','draft'].includes(request.mode)) throw new DomainError('预览模式无效。');
  if(request.version!==undefined&&!text(request.version)||request.mode==='draft'&&request.version!==undefined) throw new DomainError('预览版本无效。');
  if(request.limit!==undefined&&(!Number.isInteger(request.limit)||request.limit<1||request.limit>100)) throw new DomainError('预览数量需要在1到100之间。');
  const mode=request.mode??'published',releases=formalObjectReleases(snapshot.model,request.objectId),release=request.version?releases.find(release=>release.version===request.version):releases.at(-1);
  const result:DataPreviewResult={revision:snapshot.revision,mode,modelVersion:mode==='draft'?null:release?.version??null,objectId:request.objectId,status:'available',message:'只读来源副本，按来源并列展示。',sources:[]};
  if(mode==='published'&&!release) return {...result,status:'unpublished',message:'该本体没有指定的正式发布版本；整体或迁入历史不可用于正式查询。'};
  if(mode==='published'&&release?.deleted)return {...result,status:'object-missing',message:'该本体的此正式版本已发布删除；可指定较早的正式版本读取历史。'};
  const working=mode==='draft'?snapshot.model.working:release!.snapshot as OntologyModel['working'];
  if(!working.objects.some(o=>o.id===request.objectId)) return {...result,status:'object-missing',message:'当前模型版本不包含此对象。'};
  const bindings=working.bindings.filter(b=>b.objectId===request.objectId);
  if(!bindings.length) return {...result,status:'unbound',message:'该对象尚未绑定来源。'};
  for(const binding of bindings){
    const source=records(mode==='draft'?snapshot.model.sources:release!.snapshot.sources??snapshot.model.sources).find(s=>s.id===binding.sourceId),entity=records(source?.entities).find(e=>e.id===binding.sourceEntity);
    const p:SourcePreview={bindingId:String(binding.id),sourceId:String(binding.sourceId),sourceName:String(source?.name??binding.sourceId),sourceEntity:String(binding.sourceEntity),...(typeof source?.updatedAt==='string'?{sourceUpdatedAt:source.updatedAt}:{}),example:source?.example===true||String(source?.name).includes('示例'),adapter:'persisted-registered-source-copy',status:'available',message:'读取数据库中已登记的来源副本。',missingFields:[],rows:[]};
    if(!source||source.status!=='available'||!entity||!Array.isArray(entity.records)) {p.status='unavailable';p.message='来源不可用或尚无已持久化的记录副本。';}
    else{
      const mappings=records(binding.mappings),key=String(binding.sourceKey),rows=records(entity.records).slice(0,request.limit??50);
      p.missingFields=[...new Set([key,...mappings.map(m=>String(m.sourceField))].filter(f=>!Array.isArray(entity.fields)||!entity.fields.includes(f)))];
      p.rows=rows.map(row=>{const missing=[...p.missingFields];if(!Object.hasOwn(row,key)) missing.push(key);const values:Record<string,unknown>={};for(const m of mappings){const field=String(m.sourceField);if(Object.hasOwn(row,field)) values[String(m.propertyId)]=row[field];else missing.push(field);}return {recordId:Object.hasOwn(row,key)?String(row[key]):'',...(typeof row.updatedAt==='string'?{updatedAt:row.updatedAt}:{}),values,missingFields:[...new Set(missing)]};});
      p.missingFields=[...new Set([...p.missingFields,...p.rows.flatMap(r=>r.missingFields)])];
      if(p.missingFields.length){p.status='missing-field';p.message='来源副本缺少绑定字段，保留缺失状态。';}
      else if(!rows.length){p.status='empty';p.message='来源可用，已持久化副本没有记录。';}
    }
    result.sources.push(p);
  }
  result.status=result.sources.some(s=>s.status==='unavailable')?'unavailable':result.sources.some(s=>s.status==='missing-field')?'missing-field':result.sources.every(s=>s.status==='empty')?'empty':'available';
  return result;
}
