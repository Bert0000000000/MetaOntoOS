import seed from '../mocks/ontology-seed.json' with { type: 'json' };
import {validateExecutionBinding} from '../contracts/application.mjs';
import type { OntologyModel, OntologyService, OntologySnapshot } from '../contracts/ontology.ts';
import { ontologyPropertyTypeNames } from '../contracts/ontology.ts';
import { definitionDependencies, assertNoNewDeprecatedReferences } from './modeling-helpers.ts';
import { DRAFT_SEMANTIC_VERSION,semanticPinsOf } from './object-publication.ts';
import {validateDefaultRule,validateIdentityRuntime,validatePlatformValue} from '../contracts/object-state.ts';
export type { OntologyModel, OntologyObject, OntologyProperty, OntologyService, OntologySnapshot } from '../contracts/ontology.ts';
/** Legacy in-memory fixture used by tests only; the product reads the kernel/archive instead. */
export interface LegacyOntologyService {load(signal?:AbortSignal):Promise<OntologySnapshot>;[key:string]:unknown}
export const ONTOLOGY_STORAGE_KEY = 'metaontoos-ontology-frontend-v1';
const LEGACY_KEY = 'metaontoos-ontology-workbench-v2';
const collections = ['objects', 'relations', 'actions', 'flows', 'bindings', 'rules', 'identityRules', 'valueRules', 'measures'] as const;
type RecordValue = Record<string, unknown>;
const isRecord = (value: unknown): value is RecordValue => typeof value === 'object' && value !== null && !Array.isArray(value);
const record = (value: unknown): RecordValue => isRecord(value) ? value : {};
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const records = (value: unknown): RecordValue[] => list(value).filter(isRecord);
const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const label = (item: RecordValue): string => text(item.name) || text(item.id) || '未命名定义';

export function createOntologySeed(): OntologyModel { return clone(seed) as OntologyModel; }

/** Draft validation checks definitions only; expressions are never evaluated. */
export function validateOntologyModel(model: OntologyModel): string[] {
  const errors: string[] = [];
  const root = record(model);
  const fail = (path: string, message: string) => errors.push(`${path}：${message}`);
  const checkedRecords = (value: unknown, path: string): RecordValue[] => {
    if (!Array.isArray(value)) { fail(path, '格式无效，需要列表。'); return []; }
    for (const item of value) if (!isRecord(item)) fail(path, '列表项格式无效。');
    return records(value);
  };
  const strings = (value: unknown, path: string, required = true): string[] => {
    if (value === undefined && !required) return [];
    if (!Array.isArray(value) || value.some(item => typeof item !== 'string' || !text(item))) {
      fail(path, '格式无效，需要非空字符串列表。'); return [];
    }
    return value as string[];
  };
  const unique = (items: RecordValue[], path: string, key: string, required = true) => {
    const seen = new Set<string>();
    for (const item of items) {
      const value = text(item[key]);
      if (key === 'key' && item[key] !== undefined && (typeof item[key] !== 'string' || item[key] !== value)) fail(`${path} / ${label(item)}`, '业务编码格式无效，不能包含首尾空白。');
      if (!value && required) fail(`${path} / ${label(item)}`, `请填写${key}。`);
      if (value && seen.has(value)) fail(path, `${key}重复：${value}。`);
      if (value) seen.add(value);
    }
  };
  if (!isRecord(model) || root.schemaVersion !== 2) fail('本体模型', '格式无效，schemaVersion 必须为 2。');
  if (!isRecord(root.working)) fail('工作草稿', '格式无效。');
  if (!isRecord(root.semantics)) fail('语义目录', '格式无效。');
  const semantics = checkedRecords(record(root.semantics).items, '语义目录');
  const archivedSemantics = root.archivedSemantics === undefined ? [] : checkedRecords(root.archivedSemantics, '归档语义');
  unique(semantics, '语义目录', 'id');
  unique(archivedSemantics, '归档语义', 'id');
  for (const semantic of [...semantics, ...archivedSemantics]) {
    const versions = checkedRecords(semantic.versions, `语义 ${label(semantic)} / 版本`);
    unique(versions, `语义 ${label(semantic)}`, 'version');
    for (const version of versions) if (!isRecord(version.snapshot)) fail(`语义 ${label(semantic)}`, '版本快照格式无效。');
  }
  const semanticVersion = (id: unknown, version: unknown, historical: boolean, captured?: RecordValue[]) => {
    const items = captured ?? (historical ? [...semantics, ...archivedSemantics] : semantics);
    return items.filter(item => item.id === id).flatMap(item => records(item.versions)).find(item => item.version === version);
  };
  const checkSemantic = (id: unknown, version: unknown, path: string, historical: boolean, kind?: string, captured?: RecordValue[]) => {
    const draft = !historical && version === DRAFT_SEMANTIC_VERSION ? semantics.find(item=>item.id===id)?.draft : undefined;
    const definition = isRecord(draft) ? draft : version === DRAFT_SEMANTIC_VERSION ? undefined : semanticVersion(id, version, historical, captured)?.snapshot;
    if (!text(id) || !text(version) || !isRecord(definition)) fail(path, '引用的语义草稿或固定版本不存在；发布历史必须引用固定版本。');
    else if (kind && definition.kind !== kind) fail(path, `所引版本不是${kind}语义。`);
  };
  const sources = root.sources === undefined ? [] : checkedRecords(root.sources, '来源目录');
  unique(sources, '来源目录', 'id');
  for (const source of sources) {
    const entities = checkedRecords(source.entities, `来源 ${label(source)} / 结构`);
    unique(entities, `来源 ${label(source)} / 结构`, 'id');
    for (const entity of entities) {
      strings(entity.fields, `来源 ${label(source)} / 字段`);
      if (entity.records !== undefined) checkedRecords(entity.records, `来源 ${label(source)} / 记录`);
    }
  }
  const checkWorking = (raw: unknown, path: string, historical = false, externalReferences: RecordValue[] = [], capturedSemantics?: RecordValue[]) => {
    if (!isRecord(raw)) { fail(path, '快照格式无效。'); return; }
    const w = Object.fromEntries(collections.map(key => [key, raw[key]===undefined&&key==='measures'?[]:checkedRecords(raw[key], `${path} / ${key}`)])) as Record<typeof collections[number], RecordValue[]>;
    for (const key of collections) {
      unique(w[key], `${path} / ${key}`, 'id');
      unique(w[key], `${path} / ${key}`, 'key', key === 'objects');
      for (const item of w[key]) if (!text(item.name)) fail(`${path} / ${key}`, '请填写定义名称。');
    }
    // Captured references are accepted only by the scoped historical caller below.
    // Normal working drafts must always resolve an actual current object.
    const object = (id: unknown) => w.objects.find(item => item.id === id) ?? externalReferences.find(item=>item.id===id);
    const property = (objectId: unknown, id: unknown) => records(object(objectId)?.properties).find(item => item.id === id);
    const propertyRef = (objectId: unknown, id: unknown, context: string) => {
      if (!text(id) || !property(objectId, id)) fail(context, '引用属性不存在或不属于当前对象。');
    };
    const definitionRef = (key: typeof collections[number], id: unknown, context: string) => {
      if (!text(id) || (key==='objects' ? !object(id) : !w[key].some(item => item.id === id))) fail(context, `引用的 ${key} 定义不存在。`);
    };
    for (const item of w.objects) {
      const context = `${path} / ${label(item)}`;
      for (const key of ['id', 'name', 'key', 'parentId', 'description', 'identifier']) if (typeof item[key] !== 'string') fail(context, `${key}格式无效。`);
      if (item.example !== undefined && typeof item.example !== 'string') fail(context, '示例格式无效。');
      if (text(item.parentId) && !object(item.parentId)) fail(context, '父对象引用不存在。');
      const ancestors = new Set<unknown>();
      let ancestor: RecordValue | undefined = item;
      while (ancestor) {
        if (ancestors.has(ancestor.id)) { fail(context, '父子组织层级形成循环。'); break; }
        ancestors.add(ancestor.id); ancestor = object(ancestor.parentId);
      }
      const lifecycle = strings(item.lifecycle, `${context} / 生命周期`);
      if (new Set(lifecycle).size !== lifecycle.length) fail(context, '生命周期状态重复。');
      const refs = checkedRecords(item.semanticRefs, `${context} / 语义引用`);
      for (const ref of refs) checkSemantic(ref.semanticId, ref.version, context, historical,undefined,capturedSemantics);
      const properties = checkedRecords(item.properties, `${context} / 属性`);
      unique(properties, context, 'id'); unique(properties, context, 'key');
      for (const prop of properties) {
        const propContext = `${context} / ${label(prop)}`;
        try{validateDefaultRule(prop as any,(capturedSemantics??semantics) as any);}catch(error){fail(propContext,(error as Error).message);}
        if (!text(prop.name)) fail(propContext, '请填写属性名称。');
        if (typeof prop.type !== 'string' || !Object.hasOwn(ontologyPropertyTypeNames, prop.type)) fail(propContext, '属性业务类型无效。');
        if (typeof prop.origin !== 'string' || !['source', 'platform', 'derived'].includes(prop.origin)) fail(propContext, '属性来源类型无效。');
        if (prop.type === 'enum' && (!text(prop.enumSemanticId) || !text(prop.enumSemanticIdVersion))) fail(propContext, '枚举属性需要引用 enum 语义。');
        if (typeof prop.required !== 'boolean' || typeof prop.description !== 'string') fail(propContext, '必填条件或说明格式无效。');
        for (const key of ['example', 'expression', 'formula', 'examples']) if (prop[key] !== undefined && typeof prop[key] !== 'string') fail(propContext, `${key}格式无效。`);
        for (const [field, kind] of [['semanticId', undefined], ['unitSemanticId', 'unit'], ['enumSemanticId', 'enum']] as const) {
          const id = prop[field], version = prop[`${field}Version`];
          if (id !== undefined && typeof id !== 'string' || version !== undefined && typeof version !== 'string') fail(propContext, '语义引用格式无效。');
          if (text(id) || text(version)) checkSemantic(id, version, propContext, historical, kind,capturedSemantics);
        }
        for (const id of strings(prop.inputPropertyIds, propContext, false)) propertyRef(item.id, id, propContext);
        for (const field of ['referenceObjectId', 'targetObjectId']) if (prop[field]) definitionRef('objects', prop[field], propContext);
      }
    }
    for (const key of collections) for (const item of w[key]) {
      const context = `${path} / ${label(item)}`;
      const textFields:Record<string,string[]>={objects:[],relations:['direction','cardinality','condition'],actions:['goal','precondition','expectedResult','providerId','maintenanceTarget','confirmation','failureMeaning','unknownMeaning','compensationMeaning'],flows:['goal','trigger','participants','scope','endCondition','exceptionPath'],bindings:['maintenanceLocation'],rules:['kind','expression','scope','exceptionCondition'],identityRules:['matchPolicy','mergeImpact','splitImpact'],valueRules:['condition','exceptionHandling'],measures:[]};
      for(const field of ['description',...textFields[key]!]) if(item[field]!==undefined&&typeof item[field]!=='string') fail(context, `${field}格式无效。`);
      if(key==='rules'&&item.priority!==undefined&&(!Number.isSafeInteger(item.priority)||Number(item.priority)<0)) fail(context, '规则优先级需要非负整数。');
      if (key !== 'objects' && key !== 'relations') definitionRef('objects', item.objectId, context);
      if (['rules','identityRules','valueRules'].includes(key) && item.semanticRefs !== undefined) {
        for (const ref of checkedRecords(item.semanticRefs, `${context} / 语义引用`)) checkSemantic(ref.semanticId, ref.version, context, historical, undefined, capturedSemantics);
      }
      if (key === 'relations') { definitionRef('objects', item.from, context); definitionRef('objects', item.to, context); }
      for (const [field, target] of [['relationIds', 'relations'], ['ruleIds', 'rules'], ['dependsOnRuleIds', 'rules'], ['actionIds', 'actions'], ['bindingIds', 'bindings'], ['flowIds', 'flows'], ['identityRuleIds','identityRules'], ['valueRuleIds','valueRules']] as const) {
        for (const id of strings(item[field], `${context} / ${field}`, false)) definitionRef(target, id, context);
      }
      for (const field of ['flowId', 'actionId', 'bindingId', 'relationId', 'ruleId','identityRuleId','valueRuleId'] as const) if (item[field]) {
        const target = { flowId: 'flows', actionId: 'actions', bindingId: 'bindings', relationId: 'relations', ruleId: 'rules',identityRuleId:'identityRules',valueRuleId:'valueRules' } as const;
        definitionRef(target[field], item[field], context);
      }
      for (const id of strings(item.propertyIds, context, false)) propertyRef(item.objectId, id, context);
      if (key === 'actions') {
        if(item.execution!==undefined)try{
          const binding=validateExecutionBinding(item.execution),properties=records(w.objects.find(o=>o.id===item.objectId)?.properties);
          if(binding){
            for(const assignment of binding.assignments){
              propertyRef(item.objectId,assignment.propertyId,context);
              const property=properties.find(p=>p.id===assignment.propertyId)!;
              if(property.origin!=='platform'||property.type==='reference')throw Error('维护目标必须是支持的平台属性。');
              if('value' in assignment)validatePlatformValue(property as any,assignment.value,(capturedSemantics??semantics) as any);
              else if(!records(item.parameters).some(p=>p.name===assignment.parameter&&p.propertyId===property.id&&p.type===property.type&&p.required===true))throw Error('赋值参数必须绑定同一平台属性。');
            }
            for(const filter of binding.preconditions)propertyRef(item.objectId,filter.propertyId,context);
            if(binding.amount.kind==='sum'&&!properties.some(p=>p.id===(binding.amount as {propertyId:string}).propertyId&&p.type==='number'))throw Error('金额口径必须引用数值属性。');
          }
        }catch(error){fail(context,'应用执行绑定无效：'+(error as Error).message);}
        const parameters = checkedRecords(item.parameters, `${context} / 参数`);
        unique(parameters, context, 'name');
        for (const parameter of parameters) {
          if (!text(parameter.type)) fail(context, '参数类型无效。');
          if (typeof parameter.required !== 'boolean') fail(context, '参数必填条件无效。');
          if (parameter.propertyId) propertyRef(item.objectId, parameter.propertyId, context);
        }
        if (item.providerId && !sources.some(source => source.id === item.providerId)) fail(context, '实施能力来源引用不存在。');
      }
      if (key === 'flows') {
        const steps = checkedRecords(item.steps, `${context} / 步骤`);
        unique(steps, context, 'id');
        for (const step of steps) {
          if (!text(step.name)) fail(context, '步骤名称无效。');
          if (!['condition','action','start','end'].includes(String(step.kind))) fail(context, '步骤类型无效。');
          if (step.kind === 'action' && !text(step.actionId)) fail(context, '动作步骤必须引用动作。');
          if (step.actionId) {
            definitionRef('actions', step.actionId, context);
            if (w.actions.find(action => action.id === step.actionId)?.objectId !== item.objectId) fail(context, '动作与流程的作用对象不一致。');
          }
          for (const id of strings(step.nextIds, context)) if (!steps.some(other => other.id === id)) fail(context, '后续步骤引用不存在。');
          for(const field of ['actionId','condition','inputs','outputs']) if(step[field]!==undefined&&typeof step[field]!=='string') fail(context, `步骤 ${field}格式无效。`);
          if (step.propertyId) propertyRef(item.objectId, step.propertyId, context);
          for (const id of strings(step.propertyIds, context, false)) propertyRef(item.objectId, id, context);
        }
        const visited=new Set<unknown>(),visiting=new Set<unknown>();
        const visit=(id:unknown):boolean=>{if(visiting.has(id)) return true;if(visited.has(id)) return false;visiting.add(id);const found=steps.find(s=>s.id===id);for(const next of list(found?.nextIds)) if(visit(next)) return true;visiting.delete(id);visited.add(id);return false;};
        if(steps.some(step=>visit(step.id))) fail(context, '流程拓扑形成循环。');
        if(!steps.length) fail(context, '流程拓扑需要至少一个步骤。');
        const roots=steps.filter(step=>!steps.some(other=>list(other.nextIds).includes(step.id)));
        if(roots.length!==1) fail(context, '流程拓扑需要唯一入口，不能有孤立步骤。');
      }
      if (key === 'bindings') {
        const source = sources.find(source => source.id === item.sourceId);
        const entity = records(source?.entities).find(entity => entity.id === item.sourceEntity);
        if (!entity) fail(context, '来源结构引用不存在。');
        if(!text(item.sourceKey)||!list(entity?.fields).includes(item.sourceKey)) fail(context, '源标识字段不存在。');
        const mapped=checkedRecords(item.mappings, `${context} / 来源映射`);
        if(new Set(mapped.map(m=>m.propertyId)).size!==mapped.length) fail(context, '属性来源映射重复。');
        for (const mapping of mapped) {
          propertyRef(item.objectId, mapping.propertyId, context);
          if (!text(mapping.sourceField) || !list(entity?.fields).includes(mapping.sourceField)) fail(context, '来源字段引用不存在。');
        }
      }
      if (key === 'identityRules') {
        for (const id of strings(item.keys, context)) propertyRef(item.objectId, id, context);
        try{validateIdentityRuntime(item,records(object(item.objectId)?.properties) as any);}catch(error){fail(context,(error as Error).message);}
        if(item.runtime!=null&&w.identityRules.filter(r=>r.objectId===item.objectId&&r.runtime!=null).length>1)fail(context,'身份运行规则存在歧义，只能启用一条。');
      }
      if (key === 'valueRules') {
        propertyRef(item.objectId, item.propertyId, context);
        if(typeof item.authoritativeSourceId!=='string'||!text(item.authoritativeSourceId)) fail(context, '取值规则的权威来源必须是非空字符串。');
        const priorities=strings(item.prioritySources, `${context} / 优先来源`);
        const sourceIds = [...(typeof item.authoritativeSourceId==='string'&&text(item.authoritativeSourceId)?[item.authoritativeSourceId]:[]), ...priorities];
        for (const id of sourceIds) {
          if (!sources.some(source => source.id === id)) fail(context, '取值来源引用不存在。');
          if (!w.bindings.some(binding => binding.objectId === item.objectId && binding.sourceId === id && records(binding.mappings).some(mapping => mapping.propertyId === item.propertyId))) fail(context, '取值规则依赖的属性来源绑定不存在。');
        }
      }
      if (key === 'measures') {
        const aggregation=String(item.aggregation);
        if(!['sum','avg','count','min','max'].includes(aggregation)) fail(context, '聚合方式无效。');
        if(text(item.propertyId)){
          propertyRef(item.objectId, item.propertyId, context);
          if(aggregation!=='count'){const property=records(object(item.objectId)?.properties).find(p=>p.id===item.propertyId);if(property?.type!=='number')fail(context,'度量的统计属性必须是数值属性。');}
        }else if(aggregation!=='count') fail(context, '非计数度量需要指定统计属性。');
      }
    }
  };
  checkWorking(root.working, '工作草稿');
  const releases = checkedRecords(root.releases, '发布历史');
  const releaseIds=new Set<string>();
  for (const release of releases) {
    const path=`发布历史 ${text(release.objectName)||text(release.objectId)} v${text(release.version)}`;
    const scoped=release.objectId!==undefined;
    if(!text(release.version)||typeof release.version!=='string')fail(path,'请填写版本号。');
    if(scoped&&(!text(release.objectId)||typeof release.objectId!=='string'))fail(path,'本体对象标识格式无效。');
    const key=JSON.stringify([scoped?'object':'legacy',release.objectId??'',release.version]);
    if(releaseIds.has(key))fail(path,'同一本体对象的版本号重复。');
    releaseIds.add(key);
    if(!scoped){checkWorking(release.snapshot,path,true);continue;}
    for(const field of ['objectName','objectKey'])if(release[field]!==undefined&&typeof release[field]!=='string')fail(path,`${field}格式无效。`);
    if(release.deleted!==undefined&&typeof release.deleted!=='boolean')fail(path,'删除标记格式无效。');
    const snapshot=record(release.snapshot),owned=records(snapshot.objects);
    const references=checkedRecords(snapshot.references,`${path} / 外部对象引用`);
    unique(references,`${path} / 外部对象引用`,'id');
    for(const reference of references){
      if(Object.keys(reference).some(field=>!['id','name','key'].includes(field))||['id','name','key'].some(field=>!text(reference[field])||typeof reference[field]!=='string'))fail(path,'外部对象引用只能包含有效的 id、name 和 key。');
      if(reference.id===release.objectId)fail(path,'外部对象引用不能包含发布对象自身。');
    }
    const captured=checkedRecords(record(snapshot.semantics).items,`${path} / 语义快照`);
    unique(captured,`${path} / 语义快照`,'id');
    for(const semantic of captured){
      if(semantic.draft!==undefined)fail(path,'发布历史不能包含语义草稿。');
      const versions=checkedRecords(semantic.versions,`${path} / 语义版本`);unique(versions,path,'version');
      for(const version of versions){
        if(!isRecord(version.snapshot)||version.version===DRAFT_SEMANTIC_VERSION)fail(path,'语义历史必须保留固定版本快照。');
        for(const pin of semanticPinsOf(version.snapshot))checkSemantic(pin.semanticId,pin.version,path,true,undefined,captured);
        const definition=record(version.snapshot);
        if(definition.kind==='metric')for(const input of records(record(definition.settings).inputConcepts))if(input.semanticIdVersion!==undefined&&input.semanticIdVersion!==input.version)fail(path,'指标输入语义的版本字段不一致。');
      }
    }
    if(release.deleted){
      if(collections.some(collection=>records(snapshot[collection]).length)||references.length||captured.length)fail(path,'删除发布必须使用空的对象快照。');
    }else{
      if(owned.length!==1||owned[0]?.id!==release.objectId)fail(path,'对象版本必须且只能包含当前本体对象。');
      for(const collection of collections)if(collection!=='objects')for(const item of records(snapshot[collection]))if((collection==='relations'?item.from:item.objectId)!==release.objectId)fail(path,'对象版本不能包含其他本体对象的定义。');
    }
    checkWorking(snapshot,path,true,references,captured);
  }
  return [...new Set(errors)];
}

export function objectDependencies(model: OntologyModel, objectId: string): string[] {
  const dependencies: string[] = [];
  const w = model.working;
  for (const object of w.objects) {
    if (object.parentId === objectId) dependencies.push(`子对象“${object.name}”引用该父对象。`);
    for (const prop of object.properties) if ([prop.referenceObjectId, prop.targetObjectId].includes(objectId)) dependencies.push(`对象“${object.name}”的属性“${prop.name}”引用该对象。`);
  }
  const names = { relations: '关系', actions: '动作', flows: '流程', bindings: '绑定', rules: '业务规则', identityRules: '识别规则', valueRules: '取值规则', measures: '度量' };
  const fileSources=new Set(records((model as Record<string,unknown>).sources).filter(source=>source.mode==='file').map(source=>source.id));
  for (const key of collections) if (key !== 'objects') for (const item of records(w[key])) {
    if(key==='bindings'&&item.objectId===objectId&&((item.assetRef as Record<string,unknown>|undefined)?.provider==='local-file'||fileSources.has(item.sourceId)))continue;
    if ([item.objectId, item.from, item.to].includes(objectId)) dependencies.push(`${names[key]}“${label(item)}”引用该对象。`);
  }
  return [...new Set(dependencies)];
}

export function propertyDependencies(model: OntologyModel, objectId: string, propertyId: string): string[] {
  const dependencies: string[] = [];
  const object = model.working.objects.find(object => object.id === objectId);
  const prop = object?.properties.find(prop => prop.id === propertyId);
  if (prop && object?.identifier === prop.key) dependencies.push(`对象“${object.name}”的业务标识引用该属性。`);
  // propertyIds is validated on every typed collection, so deletion checks must
  // consume every matching prior reference rather than a subset of UI forms.
  const names = { objects: '对象', relations: '关系', actions: '动作', flows: '流程', bindings: '绑定', rules: '业务规则', identityRules: '识别规则', valueRules: '取值规则', measures: '度量' };
  for (const key of collections) for (const item of records(model.working[key])) {
    if (item.objectId === objectId && list(item.propertyIds).includes(propertyId)) dependencies.push(`${names[key]}“${label(item)}”依赖该属性。`);
  }
  for (const other of object?.properties || []) if (list(other.inputPropertyIds).includes(propertyId)) dependencies.push(`推导属性“${other.name}”依赖该属性。`);
  for (const item of model.working.bindings) if (item.objectId === objectId && records(item.mappings).some(mapping => mapping.propertyId === propertyId)) dependencies.push(`来源绑定“${label(item)}”引用该属性。`);
  for (const item of model.working.actions) if (item.objectId === objectId && records(item.parameters).some(parameter => parameter.propertyId === propertyId)) dependencies.push(`动作“${label(item)}”的参数引用该属性。`);
  for (const item of model.working.flows) if (item.objectId === objectId && records(item.steps).some(step => step.propertyId === propertyId || list(step.propertyIds).includes(propertyId))) dependencies.push(`流程“${label(item)}”的步骤引用该属性。`);
  for (const item of model.working.rules) if (item.objectId === objectId && list(item.propertyIds).includes(propertyId)) dependencies.push(`业务规则“${label(item)}”依赖该属性。`);
  for (const item of model.working.identityRules) if (item.objectId === objectId && list(item.keys).includes(propertyId)) dependencies.push(`识别规则“${label(item)}”引用该属性。`);
  for (const item of model.working.valueRules) if (item.objectId === objectId && item.propertyId === propertyId) dependencies.push(`取值规则“${label(item)}”引用该属性。`);
  for (const item of records(model.working.measures)) if (item.objectId === objectId && item.propertyId === propertyId) dependencies.push(`度量“${label(item)}”引用该属性。`);
  return [...new Set(dependencies)];
}

function assertModel(model: OntologyModel): void {
  const errors = validateOntologyModel(model);
  if (errors.length) throw new Error(`本体模型无效：\n${errors.join('\n')}`);
}
export function checkTransition(before: OntologyModel, after: OntologyModel): void {
  if (JSON.stringify(before.releases) !== JSON.stringify(after.releases)) throw new Error('发布历史不可通过草稿保存修改或删除。');
  const publications = (model: OntologyModel) => [...model.semantics.items, ...records(model.archivedSemantics)]
    .flatMap(item => records(item.versions).map(version => [JSON.stringify([item.id, version.version]), JSON.stringify(version)] as const))
    .sort(([a], [b]) => a.localeCompare(b));
  if (JSON.stringify(publications(before)) !== JSON.stringify(publications(after))) throw new Error('语义发布历史不可通过对象草稿保存修改、删除或新增。');
  assertNoNewDeprecatedReferences(before,after);
  for(const collection of collections) if(collection!=='objects') for(const item of records(before.working[collection])) if(!records(after.working[collection]).some(next=>next.id===item.id)) {
    const dependencies=definitionDependencies(before,collection,String(item.id));
    if(dependencies.length) throw new Error(`定义“${label(item)}”仍有依赖：\n${dependencies.map(i=>`${i.name}：${i.message}`).join('\n')}`);
  }
  for (const object of before.working.objects) {
    const next = after.working.objects.find(item => item.id === object.id);
    if (!next) {
      const dependencies = objectDependencies(before, object.id);
      if (dependencies.length) throw new Error(`对象“${object.name}”仍有依赖：\n${dependencies.join('\n')}`);
    } else for (const prop of object.properties) {
      const replacement = next.properties.find(item => item.id === prop.id);
      if (!replacement || replacement.key !== prop.key) {
        const dependencies = propertyDependencies(before, object.id, prop.id);
        if (dependencies.length) throw new Error(`属性“${prop.name}”仍有依赖，不能删除或修改编码：\n${dependencies.join('\n')}`);
      }
    }
  }
}
function abort(signal?: AbortSignal): void { signal?.throwIfAborted(); }
function parse(raw: string, label: string): unknown {
  try { return JSON.parse(raw); } catch { throw new Error(`${label}格式损坏，请核对保存数据。`); }
}
function readStoredSnapshot(storage: Pick<Storage, 'getItem'>): OntologySnapshot | null {
  const raw = storage.getItem(ONTOLOGY_STORAGE_KEY);
  if (raw === null) return null;
  const value = record(parse(raw, '本体存储'));
  if (value.schemaVersion !== 1 || !Number.isSafeInteger(value.revision) || Number(value.revision) < 0 || !text(value.updatedAt) || !Number.isFinite(Date.parse(text(value.updatedAt))) || !['seed', 'local', 'imported'].includes(text(value.source))) throw new Error('本体存储快照格式无效。');
  assertModel(value.model as OntologyModel);
  return value as unknown as OntologySnapshot;
}

/** The dashboard may fall back only when this returns null; malformed data throws. */
export function readOntologyFrontendModel(storage: Pick<Storage, 'getItem'>): OntologyModel | null {
  return readStoredSnapshot(storage)?.model ?? null;
}

/** Storage has no atomic cross-document transaction; commit contains no asynchronous gap. */
export function createOntologyService(storage: Pick<Storage, 'getItem' | 'setItem'>): LegacyOntologyService {
  const assertImportAvailable = () => {
    if (storage.getItem(ONTOLOGY_STORAGE_KEY) !== null) throw new Error('已有正式前端模型，旧原型导入仅允许首次初始化。');
  };
  const read = (): OntologySnapshot => {
    return readStoredSnapshot(storage) ?? { schemaVersion: 1, revision: 0, updatedAt: '2026-10-14T01:00:00.000Z', source: 'seed', model: createOntologySeed() };
  };
  const commit = (model: OntologyModel, expectedRevision: number, source: 'local' | 'imported', signal?: AbortSignal): OntologySnapshot => {
    abort(signal);
    const current = read();
    if (!Number.isSafeInteger(expectedRevision) || current.revision !== expectedRevision) throw new Error('修订冲突：其他页面已保存，请重新读取最新模型后核对。');
    assertModel(model);
    if (source === 'local') checkTransition(current.model, model);
    if (current.revision === Number.MAX_SAFE_INTEGER) throw new Error('修订号已超出可保存范围。');
    const next: OntologySnapshot = { schemaVersion: 1, revision: current.revision + 1, updatedAt: new Date().toISOString(), source, model: clone(model) };
    const encoded = JSON.stringify(next);
    abort(signal);
    // Re-read immediately before writing, so stale calls never commit over an observed revision.
    if (read().revision !== current.revision) throw new Error('修订冲突：其他页面已保存，请重新读取最新模型后核对。');
    if (source === 'imported') assertImportAvailable();
    abort(signal);
    storage.setItem(ONTOLOGY_STORAGE_KEY, encoded);
    if (storage.getItem(ONTOLOGY_STORAGE_KEY) !== encoded) throw new Error('存储写入后读回不一致，无法确认保存成功。');
    return clone(next);
  };
  return {
    async load(signal) { await Promise.resolve(); abort(signal); const result = read(); abort(signal); return clone(result); },
    async save(model: OntologyModel, expectedRevision: number, signal?: AbortSignal) {
      // Capture the submitted model before yielding to callers that may continue editing.
      const submitted = clone(model);
      await Promise.resolve();
      return commit(submitted, expectedRevision, 'local', signal);
    },
    async importPrototype(expectedRevision: number, signal?: AbortSignal) {
      await Promise.resolve(); abort(signal);
      assertImportAvailable();
      const raw = storage.getItem(LEGACY_KEY);
      if (raw === null) throw new Error('没有可导入的旧原型模型。');
      const model = parse(raw, '旧原型存储') as OntologyModel;
      return commit(model, expectedRevision, 'imported', signal);
    },
    async publishToKernel() { throw new Error('当前为浏览器本地模型，未连接语义内核。'); },
    async mirrorStatus() { return {configured:false,source:'none' as const,revision:0,digest:null,pending:0,inSync:false,hasRevision:false}; },
    async lineage() { throw new Error('当前为浏览器本地模型，未连接语义内核。'); },
  };
}
