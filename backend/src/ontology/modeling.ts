import { createHmac, timingSafeEqual } from 'node:crypto';
import type { OntologyModel, OntologySnapshot } from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import { definitionCollections,type ModelingCommand,type PublicationTarget,type PublicationCheck,type DataPreviewRequest,type DataPreviewResult,type SourcePreview } from '../../../frontend/packages/workbench/src/contracts/ontology-modeling.ts';
import { isRecord,records,formalReleases,modelDiff,semanticConsumers,definitionDependencies,assertNoNewDeprecatedReferences } from '../../../frontend/packages/workbench/src/services/modeling-helpers.ts';
import { validateOntologyModel,checkTransition } from '../../../frontend/packages/workbench/src/services/ontology-service.ts';
import { DomainError,validateModel } from './domain.ts';
interface ModelingContext {secret:string;workspaceId:string;now?:string}
const text=(v:unknown):v is string=>typeof v==='string'&&!!v.trim();
function required(value:unknown,label:string):asserts value is string{if(!text(value)||value!==value.trim()) throw new DomainError(`${label}必填且不能有首尾空白。`);}
function record(value:unknown,label:string):asserts value is Record<string,unknown>{if(!isRecord(value)) throw new DomainError(`${label}格式无效。`);}
export function canonical(value:unknown):unknown {return Array.isArray(value)?value.map(canonical):isRecord(value)?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)])):value;}
function token(s:OntologySnapshot,target:PublicationTarget,context:ModelingContext):string{return createHmac('sha256',context.secret).update(JSON.stringify(canonical({workspace:context.workspaceId,revision:s.revision,model:s.model,target}))).digest('hex');}
function targetShape(value:unknown):asserts value is PublicationTarget{
  record(value,'核对目标');if(value.kind==='semantic'){required(value.id,'语义标识');return;}if(value.kind==='restore'){required(value.version,'恢复版本');return;}if(value.kind!=='model') throw new DomainError('核对目标无效。');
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
}
function semanticErrors(draft:unknown,model:OntologyModel):string[]{
  if(!isRecord(draft)) return ['请先保存语义草稿。'];
  const errors:string[]=[];
  for(const key of ['name','key','definition','scope','changeNote']) if(!text(draft[key])) errors.push(`请填写语义 ${key}。`);
  if(!['concept','term','unit','enum','time','metric'].includes(String(draft.kind))) errors.push('语义类型无效。');
  if(draft.synonyms!==undefined&&(!Array.isArray(draft.synonyms)||draft.synonyms.some(s=>typeof s!=='string'))) errors.push('同义词格式无效。');
  const source=draft.source;if(!isRecord(source)||['title','version','location','excerpt'].some(k=>!text(source[k]))||source.available!==true) errors.push('语义依据缺失或来源不可用。');
  for(const mapping of records(draft.mappings)){
    if(mapping.available===false) errors.push('语义来源映射不可用。');
    if(mapping.sourceId&&!records(model.sources).some(s=>s.id===mapping.sourceId&&s.status==='available')) errors.push('语义来源映射的登记来源不可用。');
  }
  const settings=isRecord(draft.settings)?draft.settings:{};
  const need=(keys:string[])=>{for(const k of keys) if(!text(settings[k])) errors.push(`请填写 ${draft.kind} 口径 ${k}。`);};
  if(draft.kind==='unit') need(['symbol','meaning']);
  if(draft.kind==='enum'){
    const values=records(settings.values);if(!values.length||values.some(v=>['value','name','meaning'].some(k=>!text(v[k])))) errors.push('枚举需要值、名称与含义。');
    if(new Set(values.map(v=>v.value)).size!==values.length) errors.push('枚举值不能重复。');
  }
  if(draft.kind==='time') {need(['timezone','cycle','start','end']);if(text(settings.timezone)) try{new Intl.DateTimeFormat('en',{timeZone:settings.timezone});}catch{errors.push('时间时区无效。');}}
  if(draft.kind==='metric'){
    need(['formula','unit','grain','time','inclusion','exclusion']);
    const inputs=records(settings.inputConcepts);if(!inputs.length) errors.push('指标需要固定输入概念版本。');
    for(const input of inputs) if(!model.semantics.items.some(i=>i.id===input.semanticId&&i.deprecated!==true&&i.versions.some(v=>v.version===input.version))) errors.push('指标输入概念版本不存在或已停用。');
  }
  return errors;
}
export function checkPublication(snapshot:OntologySnapshot,target:PublicationTarget,context:ModelingContext):PublicationCheck{
  targetShape(target);
  const model=snapshot.model,errors:PublicationCheck['errors']=[],warnings:PublicationCheck['warnings']=[];
  let impacts:PublicationCheck['impacts']=[],diff:PublicationCheck['diff']=[],breaking=false;
  const issue=(message:string,path='model')=>errors.push({code:'PUBLICATION_INVALID',path,message});
  if(target.kind==='semantic'){
    const item=model.semantics.items.find(i=>i.id===target.id);if(!item) issue('语义不存在。','semantic');
    if(item?.deprecated===true) issue('停用语义不能发布。','semantic');
    for(const e of semanticErrors(item?.draft,model)) issue(e,'semantic.draft');
    const prior=item?.versions.at(-1)?.snapshot;
    diff=modelDiff(prior,item?.draft,'semantic');impacts=semanticConsumers(model,target.id);
    // Any change to a published business definition is conservatively reviewed as breaking.
    breaking=!!prior&&diff.some(d=>!['semantic.changeNote','semantic.description','semantic.synonyms'].some(p=>d.path.startsWith(p)));
  }else{
    for(const e of validateOntologyModel(model)) issue(e);
    const latest=formalReleases(model).at(-1);
    if(target.kind==='restore'){
      const release=formalReleases(model).find(r=>r.version===target.version);
      if(!release) issue('正式发布版本不存在；迁入模拟版本不能恢复。','release');
      else{
        const restored={...structuredClone(model),working:structuredClone(release.snapshot) as OntologyModel['working']};
        diff=modelDiff(model.working,restored.working,'working');
        try{validateModel(restored);checkTransition(canonical(model) as OntologyModel,canonical(restored) as OntologyModel);}catch(e){issue((e as Error).message,'restore');}
      }
    }else{
      diff=modelDiff(latest?.snapshot,model.working,'working');
      if(!model.working.objects.length) issue('模型至少需要一个对象。');
      for(const binding of model.working.bindings){const source=records(model.sources).find(s=>s.id===binding.sourceId);if(source?.status!=='available') issue(`绑定 ${binding.name} 的来源不可用。`,'bindings');}
      breaking=!!latest&&diff.length>0;
      for(const item of model.working.objects) impacts.push({collection:'objects',id:item.id,name:item.name,message:'本次发布固定该对象及其语义引用。'});
      if(model.working.valueRules.length>1) warnings.push({code:'RULE_REVIEW',path:'valueRules',message:'请人工核对多条取值规则的优先序与条件；系统不执行表达式。'});
      for(const collection of ['rules','identityRules','valueRules'] as const){
        const rules=model.working[collection];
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
        if(index<0) items.push(next);else items[index]=next;
      }else{
        required(c.id,'定义标识');const index=items.findIndex(i=>i.id===c.id);if(index<0) throw new DomainError('定义不存在。',404,'NOT_FOUND');
        const deps=definitionDependencies(before,key,c.id);if(deps.length) throw new DomainError(`仍有依赖，不能删除：${deps.map(d=>`${d.name}：${d.message}`).join('\n')}`);
        items.splice(index,1);
      }
      break;
    }
    case 'save-semantic':{
      required(c.id,'语义标识');record(c.draft,'语义草稿');
      let item=model.semantics.items.find(i=>i.id===c.id);if(!item){item={id:c.id,versions:[],draft:null,deprecated:false};model.semantics.items.push(item);}
      // Merge hidden extension keys with the prior draft or latest fixed version.
      item.draft=mergeExtensions(isRecord(item.draft)?item.draft:item.versions.at(-1)?.snapshot??{},c.draft) as Record<string,unknown>;
      semanticShape(item.draft);
      break;
    }
    case 'delete-semantic':case 'set-semantic-deprecated':{
      required(c.id,'语义标识');const item=model.semantics.items.find(i=>i.id===c.id);if(!item) throw new DomainError('语义不存在。',404,'NOT_FOUND');
      if(c.type==='set-semantic-deprecated'){if(typeof c.deprecated!=='boolean') throw new DomainError('停用状态无效。');item.deprecated=c.deprecated;}
      else if(item.versions.length) item.draft=null;else{const deps=semanticConsumers(before,c.id);if(deps.length) throw new DomainError('语义仍有依赖。');model.semantics.items=model.semantics.items.filter(i=>i.id!==c.id);}
      break;
    }
    case 'publish-semantic':case 'publish-model':{
      required(c.version,'发布版本');required(c.scope,'生效范围');required(c.changeNote,'变更说明');
      const target:PublicationTarget=c.type==='publish-semantic'?{kind:'semantic',id:c.id as string}:{kind:'model'};
      reviewed(snapshot,c,target,context);
      if(c.type==='publish-semantic'){
        const item=model.semantics.items.find(i=>i.id===c.id)!;
        if(item.draft?.scope!==c.scope) throw new DomainError('发布生效范围必须与已保存并核对的语义草稿范围一致；请先保存范围再重新核对。');
        if(item.versions.some(v=>v.version===c.version)) throw new DomainError('发布版本已存在，版本必须唯一。');
        const draft=structuredClone(item.draft) as Record<string,unknown>;
        item.versions.push({version:c.version,snapshot:{...draft,scope:c.scope,changeNote:c.changeNote},publishedAt:now,publication:'formal'});item.draft=null;
      }else{
        if(model.releases.some(r=>r.version===c.version)) throw new DomainError('发布版本已存在，版本必须唯一。');
        model.releases.push({version:c.version,snapshot:structuredClone(model.working),scope:c.scope,note:c.changeNote,publishedAt:now,publication:'formal',simulated:false});
      }
      validateModel(model);return model;
    }
    case 'restore-release':{
      required(c.version,'恢复版本');reviewed(snapshot,c,{kind:'restore',version:c.version},context);
      model.working=structuredClone(formalReleases(model).find(r=>r.version===c.version)!.snapshot) as OntologyModel['working'];break;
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
  const mode=request.mode??'published',release=request.version?formalReleases(snapshot.model).find(r=>r.version===request.version):formalReleases(snapshot.model).at(-1);
  const result:DataPreviewResult={revision:snapshot.revision,mode,modelVersion:mode==='draft'?null:release?.version??null,objectId:request.objectId,status:'available',message:'只读来源副本，按来源并列展示。',sources:[]};
  if(mode==='published'&&!release) return {...result,status:'unpublished',message:'没有指定的正式发布模型；迁入模拟版本不可用于正式查询。'};
  const working=mode==='draft'?snapshot.model.working:release!.snapshot as OntologyModel['working'];
  if(!working.objects.some(o=>o.id===request.objectId)) return {...result,status:'object-missing',message:'当前模型版本不包含此对象。'};
  const bindings=working.bindings.filter(b=>b.objectId===request.objectId);
  if(!bindings.length) return {...result,status:'unbound',message:'该对象尚未绑定来源。'};
  for(const binding of bindings){
    const source=records(snapshot.model.sources).find(s=>s.id===binding.sourceId),entity=records(source?.entities).find(e=>e.id===binding.sourceEntity);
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
