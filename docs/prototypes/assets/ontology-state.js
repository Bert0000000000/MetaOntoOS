(function (root, factory) {
  'use strict';
  const semantic = typeof module === 'object' && module.exports ? require('./semantic-state.js') : root.SemanticState;
  const applicationFlows = typeof module === 'object' && module.exports ? require('./application-flow-reference.js') : root.ApplicationFlowReference;
  const api = factory(semantic, applicationFlows);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OntologyState = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (SemanticState, ApplicationFlowReference) {
  'use strict';
  const clone = value => JSON.parse(JSON.stringify(value));
  const text = value => String(value == null ? '' : value).trim();
  const collections = ['objects', 'relations', 'actions', 'flows', 'bindings', 'rules', 'identityRules', 'valueRules'];
  const blocked = (...errors) => ({ok: false, errors: errors.flat()});
  const success = extra => ({ok: true, errors: [], ...extra});
  const currentObject = (store, id) => store.working.objects.find(item => item.id === id) || null;
  const editable = role => role === 'editor' || role === 'no-publish';
  const semanticItem = (store, id) => store.semantics.items.find(item => item.id === id);
  const semanticVersion = (store, id, version) => semanticItem(store, id)?.versions.find(item => item.version === version);
  const timestamp = () => new Date().toISOString();
  const reviewSignature = (store, scope, note) => JSON.stringify({working: store.working, scope: text(scope), note: text(note)});
  function log(store, action, collection, id, detail) {
    store.logs.push({id: `log-${store.logs.length + 1}`, action, collection, resourceId: id, detail, at: timestamp(), simulated: true});
  }
  function dirty(store) { store.review = null; }
  function generatedId(items, key, prefix) {
    const base = text(key) || `${prefix}-${Date.now().toString(36)}`;
    let id = base, n = 1;
    while (items.some(item => item.id === id)) id = `${base}-${++n}`;
    return id;
  }
  function defaults(collection) {
    const common = {description: ''};
    const specialized = {
      objects: {identifier: 'id', parentId: '', lifecycle: [], semanticRefs: [], properties: []},
      relations: {direction: 'forward', cardinality: '1:n', condition: ''},
      actions: {goal: '', parameters: [], precondition: '', expectedResult: '', providerId: '', maintenanceTarget: '', confirmation: '', failureMeaning: '', unknownMeaning: '', compensationMeaning: ''},
      flows: {goal: '', trigger: '', participants: '', endCondition: '', scope: '', exceptionPath: '', steps: []},
      bindings: {sourceEntity: '', sourceKey: 'id', maintenanceLocation: '', mappings: []},
      rules: {kind: 'constraint', expression: '', priority: 1, scope: '', exceptionCondition: '', propertyIds: []},
      identityRules: {keys: [], matchPolicy: '', mergeImpact: '', splitImpact: ''},
      valueRules: {prioritySources: [], condition: '', exceptionHandling: ''}
    };
    return {...common, ...specialized[collection]};
  }

  // These checks are prototype drafting checks, not confirmed production contracts.
  function validateAppFlowRefs(store, catalog) { return ApplicationFlowReference.validateReferences(store, catalog); }
  function validate(store, draftOnly = false, applicationCatalog = null) {
    const errors = [], w = store.working;
    if (!w || collections.some(collection => !Array.isArray(w[collection]))) return ['工作草稿缺少完整的定义集合。'];
    const objectById = id => w.objects.find(object => object.id === id);
    const propertyById = (objectId, propertyId) => objectById(objectId)?.properties.find(property => property.id === propertyId);
    const sourceById = id => store.sources.find(source => source.id === id);
    const actionById = id => w.actions.find(action => action.id === id);
    for (const collection of collections) {
      const ids = new Set(), keys = new Set();
      for (const item of w[collection]) {
        const label = `${item.name || item.id || collection}`;
        if (!text(item.id) || !text(item.name)) errors.push(`${collection}：请填写定义名称与标识。`);
        if (ids.has(item.id)) errors.push(`${label}：定义标识重复。`);
        ids.add(item.id);
        if (text(item.key)) {
          if (keys.has(item.key)) errors.push(`${label}：业务定义编码重复。`);
          keys.add(item.key);
        }
        if (collection !== 'objects' && collection !== 'relations' && !objectById(item.objectId)) errors.push(`${label}：引用的业务对象不存在。`);
      }
    }
    for (const object of w.objects) {
      if (!text(object.key)) errors.push(`${object.name}：请填写对象编码。`);
      const parentId = text(object.parentId);
      if (parentId === object.id) errors.push(`${object.name}：对象不能选择自己作为父对象。`);
      else if (parentId && !objectById(parentId)) errors.push(`${object.name}：父对象不存在，请重新选择或设为根对象。`);
      const ancestors = new Set();
      let ancestorId = object.id;
      while (ancestorId) {
        if (ancestors.has(ancestorId)) { errors.push(`${object.name}：父子组织层级形成祖先循环，请调整父对象。`); break; }
        ancestors.add(ancestorId); ancestorId = text(objectById(ancestorId)?.parentId);
      }
      if (!draftOnly && !text(object.identifier)) errors.push(`${object.name}：请填写业务标识说明。`);
      if (!Array.isArray(object.properties) || !Array.isArray(object.semanticRefs) || !Array.isArray(object.lifecycle)) { errors.push(`${object.name}：属性、语义引用与生命周期需要列表。`); continue; }
      for (const ref of object.semanticRefs) {
        if (!text(ref.version) || !semanticVersion(store, ref.semanticId, ref.version)) errors.push(`${object.name}：语义引用 ${ref.semanticId || '未明确'} 的已发布版本不可用。`);
      }
      const ids = new Set(), keys = new Set();
      for (const property of object.properties) {
        const label = `${object.name} / ${property.name || '未命名属性'}`;
        if (!text(property.id) || !text(property.name) || !text(property.key) || !text(property.type)) errors.push(`${label}：请填写属性名称、编码、标识和业务类型。`);
        if (ids.has(property.id) || keys.has(property.key)) errors.push(`${label}：属性标识或编码重复。`);
        ids.add(property.id); keys.add(property.key);
        if (!['source', 'platform', 'derived'].includes(property.origin)) errors.push(`${label}：请选择来源、平台维护或推导属性。`);
        if (!draftOnly && property.origin === 'derived' && !text(property.formula)) errors.push(`${label}：推导属性需要明确计算含义。`);
        for (const field of ['semanticId', 'unitSemanticId', 'enumSemanticId']) {
          const id = property[field];
          if (id && (!semanticItem(store, id)?.versions.length || !semanticVersion(store, id, property[`${field}Version`] || '1.0'))) errors.push(`${label}：引用的已发布语义 ${id} 不可用。`);
        }
      }
    }
    for (const relation of w.relations) {
      if (!objectById(relation.from) || !objectById(relation.to)) errors.push(`${relation.name}：关系两端必须引用现有业务对象。`);
      if (!draftOnly && (!text(relation.direction) || !text(relation.cardinality))) errors.push(`${relation.name}：请明确关系方向与数量约束。`);
    }
    for (const action of w.actions) {
      if (!draftOnly) for (const [key, label] of [['goal', '动作目标'], ['precondition', '业务前置条件'], ['expectedResult', '预期业务结果'], ['providerId', '可实施能力'], ['maintenanceTarget', '维护位置'], ['confirmation', '确认要求引用'], ['failureMeaning', '失败含义'], ['unknownMeaning', '结果不明含义']]) if (!text(action[key])) errors.push(`${action.name}：发布前请补充${label}。`);
      if (!Array.isArray(action.parameters)) { errors.push(`${action.name}：动作参数需要列表。`); continue; }
      if (action.providerId && !sourceById(action.providerId)) errors.push(`${action.name}：实施能力引用不存在。`);
      const names = new Set();
      for (const parameter of action.parameters) {
        if (!text(parameter.name) || !text(parameter.type) || names.has(parameter.name)) errors.push(`${action.name}：参数名称和类型需完整且名称唯一。`);
        if (text(parameter.propertyId) && !propertyById(action.objectId, parameter.propertyId)) errors.push(`${action.name} / 参数“${parameter.name || '未命名'}”：关联属性不属于当前作用对象，请重新选择或解除引用。`);
        names.add(parameter.name);
      }
    }
    for (const flow of w.flows) {
      if (!draftOnly) for (const [key, label] of [['goal', '流程目标'], ['trigger', '触发条件'], ['participants', '参与者'], ['endCondition', '结束条件'], ['scope', '适用范围'], ['exceptionPath', '异常路径']]) if (!text(flow[key])) errors.push(`${flow.name}：发布前请补充${label}。`);
      if (!Array.isArray(flow.steps)) { errors.push(`${flow.name}：流程步骤需要列表。`); continue; }
      const ids = new Set(flow.steps.map(step => step.id));
      if (ids.size !== flow.steps.length) errors.push(`${flow.name}：流程步骤标识重复。`);
      for (const step of flow.steps) {
        if (!text(step.id) || !text(step.name)) errors.push(`${flow.name}：流程步骤需填写名称与标识。`);
        if (step.actionId && !actionById(step.actionId)) errors.push(`${flow.name} / ${step.name}：引用的动作定义不存在。`);
        if (step.actionId && actionById(step.actionId)?.objectId !== flow.objectId) errors.push(`${flow.name} / ${step.name}：动作与流程作用对象不一致。`);
        if ((step.nextIds || []).some(id => !ids.has(id))) errors.push(`${flow.name} / ${step.name}：后续步骤不存在。`);
      }
    }
    for (const binding of w.bindings) {
      const source = sourceById(binding.sourceId), entity = source?.entities.find(entity => entity.id === binding.sourceEntity);
      if (!entity) errors.push(`${binding.name}：来源结构示例不存在，请到数据中心核对。`);
      if (!draftOnly && (!text(binding.sourceKey) || !text(binding.maintenanceLocation))) errors.push(`${binding.name}：请明确源记录标识与维护位置。`);
      if (!Array.isArray(binding.mappings)) { errors.push(`${binding.name}：来源属性对应需要列表。`); continue; }
      for (const mapping of binding.mappings) {
        if (!propertyById(binding.objectId, mapping.propertyId)) errors.push(`${binding.name}：属性对应引用不存在。`);
        if (!text(mapping.sourceField) || (entity && !entity.fields.includes(mapping.sourceField))) errors.push(`${binding.name}：来源字段 ${mapping.sourceField || '未明确'} 不存在。`);
      }
    }
    for (const rule of w.rules) {
      if (!draftOnly && !text(rule.expression)) errors.push(`${rule.name}：请填写业务规则含义。`);
      if ((rule.propertyIds || []).some(id => !propertyById(rule.objectId, id))) errors.push(`${rule.name}：依赖的业务属性不存在。`);
      if ((rule.dependsOnRuleIds || []).some(id => !w.rules.some(r => r.id === id))) errors.push(`${rule.name}：依赖的规则不存在。`);
    }
    for (const rule of w.identityRules) {
      if (!Array.isArray(rule.keys)) errors.push(`${rule.name}：对象识别属性需要列表。`);
      else {
        if (!draftOnly && !rule.keys.length) errors.push(`${rule.name}：请选择对象识别属性。`);
        if (rule.keys.some(id => !propertyById(rule.objectId, id))) errors.push(`${rule.name}：对象识别属性不存在。`);
      }
    }
    for (const rule of w.valueRules) {
      if (!propertyById(rule.objectId, rule.propertyId)) errors.push(`${rule.name}：取值属性不存在。`);
      if (!draftOnly && !text(rule.authoritativeSourceId)) errors.push(`${rule.name}：请明确权威来源，不预设自动回退。`);
      for (const id of [rule.authoritativeSourceId, ...(rule.prioritySources || [])].filter(Boolean)) {
        if (!sourceById(id)) errors.push(`${rule.name}：取值来源不存在。`);
        else if (!w.bindings.some(binding => binding.objectId === rule.objectId && binding.sourceId === id && binding.mappings.some(mapping => mapping.propertyId === rule.propertyId))) errors.push(`${rule.name}：取值来源尚未绑定该对象属性。`);
      }
    }
    return [...new Set([...errors, ...validateAppFlowRefs(store, applicationCatalog)])];
  }

  function dependencies(store, collection, id) {
    const impacts = [], w = store.working;
    const add = (target, item, reason) => impacts.push({collection: target, id: item.id, name: item.name, reason});
    if (collection === 'properties') return w.objects.filter(object => object.properties.some(property => property.id === id)).flatMap(object => propertyDependencies(store, object.id, id));
    if (collection === 'semantics') {
      for (const object of w.objects) {
        const reasons = [];
        if (object.semanticRefs.some(ref => ref.semanticId === id)) reasons.push('对象业务含义引用');
        for (const property of object.properties) if ([property.semanticId, property.unitSemanticId, property.enumSemanticId].includes(id)) reasons.push(`属性“${property.name}”的语义或口径引用`);
        if (reasons.length) add('objects', object, reasons.join('；'));
      }
      for (const release of store.releases) for (const object of release.snapshot.objects) {
        const reasons = [];
        if (object.semanticRefs.some(ref => ref.semanticId === id)) reasons.push(`对象“${object.name}”的业务含义历史引用`);
        for (const property of object.properties) if ([property.semanticId, property.unitSemanticId, property.enumSemanticId].includes(id)) reasons.push(`对象“${object.name}” / 属性“${property.name}”的语义或口径历史引用`);
        if (reasons.length) add('objects', object, `已发布 v${release.version}：${reasons.join('；')}，需保留语义历史。`);
      }
      return impacts;
    }
    for (const target of collections) for (const item of w[target]) {
      if (target === collection && item.id === id) continue;
      if (collection === 'objects' && (item.objectId === id || item.from === id || item.to === id)) add(target, item, '引用该业务对象');
      if (collection === 'objects' && target === 'objects' && text(item.parentId) === id) add(target, item, '子对象引用该父对象，请先调整组织层级或删除无依赖子对象');
      if (collection === 'actions' && target === 'flows' && item.steps.some(step => step.actionId === id)) add(target, item, '流程步骤引用该业务动作');
      if (collection === 'rules' && (item.ruleIds || item.dependsOnRuleIds || []).includes(id)) add(target, item, '引用该业务规则');
      if (collection === 'flows' && item.flowId === id) add(target, item, '引用该流程定义');
      if (collection === 'relations' && (item.relationIds || []).includes(id)) add(target, item, '引用该关系定义');
      if (collection === 'bindings' && target === 'valueRules') {
        const binding = w.bindings.find(binding => binding.id === id);
        const alternative = binding && w.bindings.some(other => other.id !== id && other.objectId === binding.objectId && other.sourceId === binding.sourceId && other.mappings.some(mapping => mapping.propertyId === item.propertyId));
        if (binding && !alternative && item.objectId === binding.objectId && [item.authoritativeSourceId, ...(item.prioritySources || [])].includes(binding.sourceId) && binding.mappings.some(mapping => mapping.propertyId === item.propertyId)) add(target, item, '取值规则依赖该来源属性绑定');
      }
    }
    return impacts;
  }

  function propertyDependencies(store, objectId, propertyId) {
    const impacts = [], w = store.working, object = currentObject(store, objectId), property = object?.properties.find(p => p.id === propertyId);
    const add = (collection, item, reason) => impacts.push({collection, id: item.id, name: item.name, reason});
    for (const binding of w.bindings) if (binding.objectId === objectId && binding.mappings.some(m => m.propertyId === propertyId)) add('bindings', binding, '来源映射引用该属性');
    for (const rule of w.identityRules) if (rule.objectId === objectId && rule.keys.includes(propertyId)) add('identityRules', rule, '对象识别引用该属性');
    for (const rule of w.valueRules) if (rule.objectId === objectId && rule.propertyId === propertyId) add('valueRules', rule, '取值规则引用该属性');
    for (const rule of w.rules) if (rule.objectId === objectId && (rule.propertyIds || []).includes(propertyId)) add('rules', rule, '业务规则引用该属性');
    for (const other of object?.properties || []) if (other.id !== propertyId && (other.inputPropertyIds || []).includes(propertyId)) add('objects', object, `推导属性“${other.name}”依赖该属性`);
    for (const action of w.actions) if (action.objectId === objectId && action.parameters.some(p => p.propertyId === propertyId)) add('actions', action, '动作参数引用该属性');
    if (property && object.identifier === property.key) add('objects', object, '对象业务标识引用该属性');
    return impacts;
  }

  function upsert(store, collection, data, role = 'editor', applicationCatalog = null) {
    if (!editable(role)) return blocked('模拟只读身份没有定义编辑权限。');
    if (!collections.includes(collection)) return blocked('该集合不属于本体定义草稿管理；来源配置由数据中心负责。');
    if (!data || typeof data !== 'object') return blocked('请提供完整的定义内容。');
    const items = store.working[collection], old = items.find(item => item.id === data.id);
    const id = text(data.id) || generatedId(items, data.key, collection);
    const next = {...defaults(collection), ...(old ? clone(old) : {}), ...clone(data), id};
    const proposal = clone(store);
    const index = proposal.working[collection].findIndex(item => item.id === id);
    if (index < 0) proposal.working[collection].push(next); else proposal.working[collection][index] = next;
    const errors = validate(proposal, true, applicationCatalog);
    if (errors.length) return blocked(errors);
    store.working[collection] = proposal.working[collection]; dirty(store);
    log(store, old ? 'update-definition' : 'create-definition', collection, id, next.name);
    return success({id});
  }

  function remove(store, collection, id, role = 'editor') {
    if (!editable(role)) return blocked('模拟只读身份没有定义删除权限。');
    if (!collections.includes(collection) && collection !== 'semantics') return blocked('该集合不属于本体定义管理；不能在本体删除来源配置或业务事实。');
    const items = collection === 'semantics' ? store.semantics.items : store.working[collection];
    const item = items.find(item => item.id === id);
    if (!item) return blocked('未找到待删除的定义。');
    const impacts = dependencies(store, collection, id);
    if (impacts.length) return {...blocked(impacts.map(i => `“${i.name}”：${i.reason}，请先解除草稿引用。`)), impacts};
    if (collection === 'semantics') {
      if (item.versions.length) {
        store.archivedSemantics ||= [];
        store.archivedSemantics.push({...clone(item), draft: null, review: null, archivedAt: timestamp()});
      }
      store.semantics.items = items.filter(item => item.id !== id);
    } else store.working[collection] = items.filter(item => item.id !== id);
    dirty(store); log(store, 'delete-definition-draft', collection, id, '已发布历史保留；不修改业务事实。');
    return success({id, impacts: []});
  }

  function upsertProperty(store, objectId, data, role = 'editor', applicationCatalog = null) {
    if (!editable(role)) return blocked('模拟只读身份没有属性编辑权限。');
    const object = currentObject(store, objectId);
    if (!object) return blocked('未找到该业务对象。');
    const next = clone(object), old = next.properties.find(property => property.id === data.id);
    const id = text(data.id) || generatedId(next.properties, data.key && `${objectId}-${data.key}`, 'property');
    const property = {description: '', required: false, origin: 'platform', ...(old || {}), ...clone(data), id};
    const index = next.properties.findIndex(property => property.id === id);
    if (index < 0) next.properties.push(property); else next.properties[index] = property;
    const result = upsert(store, 'objects', next, role, applicationCatalog);
    return result.ok ? success({id}) : result;
  }

  function removeProperty(store, objectId, propertyId, role = 'editor', applicationCatalog = null) {
    if (!editable(role)) return blocked('模拟只读身份没有属性删除权限。');
    const object = currentObject(store, objectId);
    if (!object?.properties.some(property => property.id === propertyId)) return blocked('未找到待删除的业务属性。');
    const impacts = propertyDependencies(store, objectId, propertyId);
    if (impacts.length) return {...blocked(impacts.map(i => `“${i.name}”：${i.reason}，请先解除草稿引用。`)), impacts};
    const next = clone(object); next.properties = next.properties.filter(property => property.id !== propertyId);
    const result = upsert(store, 'objects', next, role, applicationCatalog);
    return result.ok ? success({id: propertyId, impacts: []}) : result;
  }

  function releaseImpacts(store) {
    const previous = store.releases.at(-1)?.snapshot;
    return collections.flatMap(collection => store.working[collection].filter(item => !previous || JSON.stringify(previous[collection].find(old => old.id === item.id)) !== JSON.stringify(item)).map(item => ({collection, id: item.id, name: item.name, reason: '定义变更：消费者需要核对适用版本与兼容性'})))
      .concat(previous ? collections.flatMap(collection => previous[collection].filter(item => !store.working[collection].some(current => current.id === item.id)).map(item => ({collection, id: item.id, name: item.name, reason: '草稿移除：历史引用与运行中任务仍需分别核对'}))) : []);
  }
  function checkRelease(store, scope, note, applicationCatalog = null) {
    const errors = validate(store, false, applicationCatalog), impacts = releaseImpacts(store);
    if (!text(scope)) errors.push('请明确本次发布的生效范围。');
    if (!text(note)) errors.push('请填写本次变更说明。');
    if (errors.length) { dirty(store); return {...blocked(errors), impacts}; }
    store.review = {signature: reviewSignature(store, scope, note), scope: text(scope), note: text(note), checkedAt: timestamp(), simulated: true};
    return success({impacts});
  }
  function publish(store, scope, note, role = 'editor', applicationCatalog = null) {
    if (role !== 'editor') return blocked('当前模拟身份没有模型发布权限。');
    const errors = validate(store, false, applicationCatalog);
    if (!text(scope) || !text(note)) errors.push('发布需要明确生效范围与变更说明。');
    if (errors.length) return blocked(errors);
    if (!store.review || store.review.signature !== reviewSignature(store, scope, note)) return blocked('请先核对当前草稿、范围和说明；修改后需重新核对。');
    const previous = store.releases.at(-1)?.version;
    const version = previous ? `${Number(previous.split('.')[0])}.${Number(previous.split('.')[1] || 0) + 1}` : '1.0';
    store.releases.push({version, snapshot: clone(store.working), scope: text(scope), note: text(note), publishedAt: timestamp(), simulated: true});
    dirty(store); log(store, 'publish-model-preview', 'releases', version, '组合模型发布仅为原型方案；不更新事实、消费者或运行任务。');
    return success({version});
  }
  function restore(store, version, role = 'editor') {
    if (!editable(role)) return blocked('模拟只读身份不能还原工作草稿。');
    const release = store.releases.find(release => release.version === version);
    if (!release) return blocked('所选已发布版本不存在。');
    store.working = clone(release.snapshot); dirty(store);
    log(store, 'restore-working-draft', 'releases', version, '只形成工作草稿，历史、业务事实和运行任务保持原样。');
    return success({version});
  }

  function objectHierarchy(store) {
    const objects = store.working.objects, byId = new Map(objects.map(object => [object.id, object]));
    const childIds = id => objects.filter(object => text(object.parentId) === id).map(object => object.id);
    const hierarchy = [], visited = new Set();
    function visit(object, path) {
      if (visited.has(object.id)) return;
      visited.add(object.id);
      const nextPath = [...path, object.id], children = childIds(object.id);
      hierarchy.push({id: object.id, depth: path.length, parentId: text(object.parentId), path: nextPath, children});
      children.forEach(id => visit(byId.get(id), nextPath));
    }
    objects.filter(object => !text(object.parentId) || !byId.has(text(object.parentId))).forEach(object => visit(object, []));
    // A defensive fallback for previously stored malformed data avoids an endless traversal.
    objects.filter(object => !visited.has(object.id)).forEach(object => visit(object, []));
    return hierarchy;
  }

  function objectLineage(store, objectId) {
    const objects = new Set(store.working.objects.map(object => object.id)), relations = store.working.relations;
    if (!objects.has(objectId)) return {objectId, upstream: [], downstream: [], edges: []};
    const forward = new Map(), reverse = new Map(), edgeIds = new Set();
    const arc = (from, to, relation) => {
      if (!objects.has(from) || !objects.has(to)) return;
      if (!forward.has(from)) forward.set(from, []);
      if (!reverse.has(to)) reverse.set(to, []);
      forward.get(from).push({id: to, edgeId: relation.id});
      reverse.get(to).push({id: from, edgeId: relation.id});
    };
    relations.forEach(relation => { arc(relation.from, relation.to, relation); if (relation.direction === 'bidirectional') arc(relation.to, relation.from, relation); });
    const traverse = graph => {
      const seen = new Set([objectId]), queue = [objectId], reached = [];
      for (let i = 0; i < queue.length; i++) for (const next of graph.get(queue[i]) || []) {
        edgeIds.add(next.edgeId);
        if (!seen.has(next.id)) { seen.add(next.id); queue.push(next.id); reached.push(next.id); }
      }
      return reached;
    };
    const upstream = traverse(reverse), downstream = traverse(forward);
    return {objectId, upstream, downstream, edges: clone(relations.filter(relation => edgeIds.has(relation.id)))};
  }

  function entitySummary(store, objectId) {
    const release = store.releases.at(-1);
    const result = {count: null, status: 'not-published', recordIds: [], definitionVersion: release?.version || null, availableSources: 0, totalSources: 0, reason: '对象尚无已发布定义，不能提供实体数量。'};
    if (!release) return result;
    if (!release.snapshot.objects.some(object => object.id === objectId)) return {...result, status: 'not-found', reason: '当前对象尚未在最新模型版本发布。'};
    const bindings = release.snapshot.bindings.filter(binding => binding.objectId === objectId);
    const sourceIds = [...new Set(bindings.map(binding => binding.sourceId))];
    result.totalSources = sourceIds.length;
    if (!bindings.length) return {...result, status: 'no-bindings', reason: '已发布对象尚无来源绑定，实体数量未知。'};
    const recordIds = new Set();
    let partial = false, identityUnavailable = false;
    for (const sourceId of sourceIds) {
      const source = store.sources.find(source => source.id === sourceId);
      if (source?.status !== 'available') { partial = true; continue; }
      const sourceBindings = bindings.filter(binding => binding.sourceId === sourceId);
      let returned = false;
      for (const binding of sourceBindings) {
        const entity = source.entities.find(entity => entity.id === binding.sourceEntity);
        if (!Array.isArray(entity?.records)) { partial = true; continue; }
        if (!Array.isArray(entity.fields) || !entity.fields.includes(binding.sourceKey)) { partial = true; identityUnavailable = true; continue; }
        if (!entity.records.length) returned = true;
        let identified = 0;
        for (const record of entity.records) {
          const id = text(record[binding.sourceKey]);
          if (id) { recordIds.add(id); identified++; } else { partial = true; identityUnavailable = true; }
        }
        if (identified) returned = true;
      }
      if (returned) result.availableSources++; else partial = true;
    }
    if (identityUnavailable && !recordIds.size) return {...result, status: 'unavailable', reason: '来源返回了记录或结构，但无法形成有效统一标识；不能把无法识别的记录计为零实体。'};
    if (!result.availableSources) return {...result, status: 'unavailable', reason: '全部已绑定来源不可用或未返回记录集合，实体数量未知。'};
    return {...result, count: recordIds.size, status: partial ? 'partial' : 'ready', recordIds: [...recordIds], reason: partial ? '仅统计可用来源返回的已知统一标识，部分来源不可用或记录标识缺失；数量可能不完整。' : '按最新已发布来源绑定的示例记录标识去重；不累计子对象，不代表企业真实实体数量。'};
  }

  function queryObject(store, objectId, recordId = `${objectId}-001`) {
    recordId = text(recordId) || `${objectId}-001`;
    const release = store.releases.at(-1);
    const unavailable = (status, reason) => ({recordId, values: [], relationships: [], definitionVersion: release?.version || null, status, reason});
    if (!release) return unavailable('not-published', '没有已发布业务定义可供查询。');
    const w = release.snapshot, object = w.objects.find(object => object.id === objectId);
    if (!object) return unavailable('not-found', '该对象尚未在当前版本发布。');
    const bindings = w.bindings.filter(binding => binding.objectId === objectId);
    const sourceRecords = bindings.map(binding => {
      const source = store.sources.find(source => source.id === binding.sourceId);
      const entity = source?.entities.find(entity => entity.id === binding.sourceEntity);
      const record = entity?.records.find(record => String(record[binding.sourceKey]) === String(recordId));
      return {binding, source, record};
    });
    if (!sourceRecords.some(entry => entry.record)) return unavailable('not-found', '示例来源中没有找到该统一对象记录。');
    let exception = false;
    const values = object.properties.map(property => {
      const sources = sourceRecords.flatMap(({binding, source, record}) => {
        const mapping = binding.mappings.find(mapping => mapping.propertyId === property.id);
        if (!mapping || !source) return [];
        return [{sourceId: source.id, name: source.name, value: record?.[mapping.sourceField] ?? null, updatedAt: record?.updatedAt || null, maintenanceLocation: binding.maintenanceLocation, available: source.status === 'available', mode: source.mode, sourceRecordId: record?.[binding.sourceKey] || null}];
      });
      const rule = w.valueRules.find(rule => rule.objectId === objectId && rule.propertyId === property.id);
      const conflict = new Set(sources.filter(source => source.value !== null).map(source => JSON.stringify(source.value))).size > 1;
      let adoptedValue = null, reason;
      if (rule) {
        const authoritative = sources.find(source => source.sourceId === rule.authoritativeSourceId);
        if (!authoritative?.available) { exception = true; reason = '权威来源不可用，保留其他来源值；未配置并核对回退规则，不自动替代。'; }
        else if (authoritative.value === null) { exception = true; reason = '权威来源缺少该值，需按业务用途核对例外；不自动采用其他来源。'; }
        else { adoptedValue = authoritative.value; reason = `按已发布规则“${rule.name}”采用 ${authoritative.name}；${conflict ? '保留来源差异。' : '来源值可对照。'}`; }
      } else if (sources.length === 1 && sources[0].available && sources[0].value !== null) { adoptedValue = sources[0].value; reason = '单一已绑定来源，保留维护位置和获取依据。'; }
      else if (!sources.length) { reason = property.origin === 'derived' ? '推导属性仅展示业务含义，实际计算由数据中心提供。' : '属性尚无已绑定的示例事实。'; }
      else { exception = true; reason = '多个来源缺少明确采用值规则，等待专业核对。'; }
      return {propertyId: property.id, name: property.name, adoptedValue, ruleVersion: release.version, sources, conflict, reason};
    });
    const relationships = w.relations.filter(relation => relation.from === objectId || relation.to === objectId).map(relation => ({id: relation.id, name: relation.name, from: relation.from, to: relation.to, direction: relation.direction, cardinality: relation.cardinality, condition: relation.condition, exampleOnly: true, note: '关系定义示例；没有据此认定真实关联事实。'}));
    return {recordId, values, relationships, definitionVersion: release.version, status: exception ? 'exception' : 'ready', semanticRefs: clone(object.semanticRefs), sourceEvidence: '固定模拟事实；没有访问企业系统。'};
  }

  function propose(store, input, objectId) {
    if (!text(input)) return [];
    const suffix = store.candidates.length + 1;
    const partner = objectId ? store.working.objects.find(object => object.id === objectId) : store.working.objects.find(object => object.id === 'partner') || store.working.objects[0];
    if (objectId && !partner) return [];
    const workItem = store.working.objects.find(object => object.id === 'work-item' && object.id !== partner?.id) || store.working.objects.find(object => object.id !== partner?.id);
    const action = store.working.actions.find(action => action.id === 'maintain-partner' && action.objectId === partner?.id) || store.working.actions.find(action => action.objectId === partner?.id);
    const checkStepId = `candidate-flow-${suffix}-check`, actionStepId = `candidate-flow-${suffix}-maintain`;
    const candidates = [
      {id: `candidate-object-${suffix}`, kind: 'object', name: '业务协作对象（候选）', description: `根据表达“${text(input)}”提出的对象定义示例。`, basis: '当前业务人员输入的固定模拟候选；未取得外部资料或正式确认。', question: '是否为独立业务对象，其标识和边界是什么？', status: 'pending', data: {key: `collaboration_candidate_${suffix}`, identifier: 'id', lifecycle: ['active'], semanticRefs: [], properties: []}},
      {id: `candidate-relation-${suffix}`, kind: 'relation', name: '业务参与关系（候选）', description: `示例候选：“${partner?.name || '当前对象'}”参与“${workItem?.name || '待明确对象'}”，只描述关联的业务含义。`, basis: `业务人员输入：${text(input)}；以当前对象“${partner?.name || '未选择'}”形成固定模拟关系候选，不认定真实关联事实。`, question: '参与关系的方向、数量约束和成立依据是否准确？', status: 'pending', data: {key: `participation_candidate_${suffix}`, from: partner?.id || '', to: workItem?.id || '', direction: 'forward', cardinality: 'one-many', condition: '存在明确业务参与依据；条件由业务人员继续核对'}},
      {id: `candidate-rule-${suffix}`, kind: 'rule', name: '业务数量核对（候选）', description: '示例候选：业务数量不能为负，需要核对适用条件。', basis: `业务人员输入：${text(input)}；以当前对象“${partner?.name || '未选择'}”形成固定模拟候选。`, question: '该条件是否对当前业务对象适用，是否存在例外？', status: 'pending', data: {objectId: partner?.id || '', kind: 'validation', expression: 'quantity >= 0', priority: 1, scope: '业务数量说明范围待核对', exceptionCondition: '例外尚待业务人员说明', propertyIds: partner?.properties.filter(p => p.key === 'quantity').map(p => p.id) || []}},
      {id: `candidate-flow-${suffix}`, kind: 'flow', name: '业务信息核对与维护流程（候选）', description: '固定模拟流程候选：先核对状态，再引用已有维护动作；不启动任务或执行操作。', basis: `业务人员输入：${text(input)}；以当前对象“${partner?.name || '未选择'}”及其动作定义形成固定模拟编排，未经业务确认。`, question: '触发、参与者、步骤前置条件和异常路径是否适用于这一业务范围？' + (action ? '' : '当前对象没有动作契约，请先明确可引用的业务动作。'), status: 'pending', data: {key: `maintenance_candidate_${suffix}`, objectId: partner?.id || '', goal: '核对业务条件后维护基本信息', trigger: '业务人员提出明确维护需求', participants: '业务核对人员与被授权执行者', endCondition: '业务结果由应用中心核对完成', scope: `示例${partner?.name || '业务对象'}范围，发布前需明确适用内容`, exceptionPath: '状态无效、资料缺失、授权不足或结果未知时等待核对', steps: [{id: checkStepId, name: '核对业务状态', kind: 'condition', actionId: '', condition: '对象状态有效且来源可用', nextIds: [actionStepId], inputs: '统一对象引用与状态依据', outputs: '可供后续业务判断的核对结论'}, {id: actionStepId, name: action ? '引用维护动作' : '澄清待引用业务动作', kind: action ? 'action' : 'condition', actionId: action?.id || '', condition: action ? '由应用中心组织权限与必要人工确认' : '当前对象动作尚待明确，仅保存业务说明候选', nextIds: [], inputs: '明确的维护参数', outputs: '业务结果核对要求'}]}}
    ];
    store.candidates.push(...candidates); log(store, 'propose-candidates', 'candidates', candidates[0].id, '候选不修改工作定义或已发布内容。');
    return clone(candidates);
  }
  function updateCandidate(store, id, data, role = 'editor') {
    if (!editable(role)) return blocked('模拟只读身份不能修订建模候选。');
    const candidate = store.candidates.find(candidate => candidate.id === id);
    if (!candidate || candidate.status !== 'pending') return blocked('只能修订尚未处理的候选。');
    if (!data || typeof data !== 'object' || !text(data.name)) return blocked('请填写候选定义名称。');
    const revised = clone(data);
    const clarification = text(revised.candidateClarification);
    candidate.name = text(revised.name); candidate.description = text(revised.description);
    delete revised.name; delete revised.description; delete revised.candidateClarification;
    candidate.data = revised; candidate.revised = true;
    candidate.revisionNote = clarification || '已修订候选定义，等待继续核对与明确采用。';
    if (clarification) candidate.question = clarification;
    candidate.revisedAt = timestamp();
    log(store, 'revise-candidate', 'candidates', id, '仅修订候选，依据保留；工作草稿和已发布模型尚未改变。');
    return success({id});
  }
  function applyCandidate(store, id, role = 'editor', applicationCatalog = null) {
    if (!editable(role)) return blocked('模拟只读身份不能采用候选。');
    const candidate = store.candidates.find(candidate => candidate.id === id);
    if (!candidate || candidate.status !== 'pending') return blocked('候选不存在或已经处理。');
    const collection = {object: 'objects', relation: 'relations', rule: 'rules', flow: 'flows'}[candidate.kind];
    if (!collection) return blocked('当前候选类型不能转换为模型草稿。');
    const result = upsert(store, collection, {...clone(candidate.data), name: candidate.name, description: candidate.description}, role, applicationCatalog);
    if (!result.ok) return result;
    candidate.status = 'applied'; candidate.definitionId = result.id; candidate.decidedAt = timestamp();
    return result;
  }
  function rejectCandidate(store, id, role = 'editor') {
    if (!editable(role)) return blocked('模拟只读身份不能处理候选。');
    const candidate = store.candidates.find(candidate => candidate.id === id);
    if (!candidate || candidate.status !== 'pending') return blocked('候选不存在或已经处理。');
    candidate.status = 'rejected'; candidate.decidedAt = timestamp(); log(store, 'reject-candidate', 'candidates', id, '不修改任何模型定义。');
    return success({id});
  }
  function resolveException(store, id, note, scope, role = 'editor') {
    if (!editable(role)) return blocked('模拟只读身份不能记录例外核对结论。');
    const exception = store.exceptions.find(exception => exception.id === id);
    if (!exception) return blocked('没有找到待核对例外。');
    if (!text(note) || !text(scope)) return blocked('请填写核对说明和结论适用范围。');
    const evidence = () => {
      const result = queryObject(store, exception.objectId, exception.recordId || undefined);
      const value = result.values.find(value => value.propertyId === exception.propertyId);
      return {adoptedValue: value?.adoptedValue ?? null, reason: value?.reason || result.reason || '当前查询没有该属性的有效采用值依据。', definitionVersion: result.definitionVersion, ruleVersion: value?.ruleVersion || result.definitionVersion};
    };
    const before = evidence();
    exception.resolutionHistory ||= [];
    if (exception.resolution) exception.resolutionHistory.push(clone(exception.resolution));
    exception.status = 'resolved';
    const after = evidence();
    exception.resolution = {note: text(note), scope: text(scope), checkedAt: timestamp(), role, simulated: true, before, after, explanation: '本次专业核对前后采用值与获取依据保持一致。结论不覆盖来源事实或取值规则；跨次查询的变化应追溯已发布规则版本和来源可用性。'};
    log(store, 'resolve-professional-exception', 'exceptions', id, '仅记录专业核对说明，不覆盖来源事实或授权业务写动作。');
    return success({id});
  }

  function createDemo() {
    const names = {'partner': '业务伙伴', 'work-item': '业务事项', 'resource': '业务资源'};
    const properties = objectId => [
      {id: `${objectId}-name`, name: '名称', key: 'name', type: 'string', origin: 'source', required: true, description: '当前业务对象的规范称呼。'},
      {id: `${objectId}-status`, name: '业务状态', key: 'status', type: 'enum', origin: 'platform', required: true, enumSemanticId: 'status', enumSemanticIdVersion: '1.0', description: '业务使用状态，含义引用已发布语义。'},
      {id: `${objectId}-quantity`, name: '业务数量', key: 'quantity', type: 'number', origin: 'source', required: false, unitSemanticId: 'quantity-unit', unitSemanticIdVersion: '1.0', description: '按规范单位表达的示例业务数量。'}
    ];
    const objects = Object.entries(names).map(([id, name]) => ({id, name, key: id.replace('-', '_'), parentId: id === 'resource' ? 'work-item' : '', description: '中性的跨行业业务描述示例，不限定首个业务场景。', identifier: '跨来源统一业务标识；格式与匹配机制继续讨论', lifecycle: ['active', 'inactive'], semanticRefs: id === 'partner' ? [{semanticId: 'partner', version: '1.0'}] : [], properties: properties(id)}));
    const sources = [
      {id: 'source-a', name: '示例 A 系统', mode: 'sync', status: 'available', entities: []},
      {id: 'source-b', name: '示例 B 系统', mode: 'on-demand', status: 'available', entities: []},
      {id: 'platform', name: '平台内示例记录', mode: 'sync', status: 'available', entities: []}
    ];
    for (const source of sources) source.entities = objects.map(object => ({id: object.id, name: `${object.name}示例结构`, keyField: 'id', fields: ['id', 'name', 'status', 'quantity'], records: [{id: `${object.id}-001`, name: `${object.name}示例 A`, status: source.id === 'source-b' ? 'inactive' : 'active', quantity: source.id === 'source-a' ? 8 : source.id === 'source-b' ? 11 : 9, updatedAt: source.id === 'source-b' ? '2026-10-14T03:00:00.000Z' : '2026-10-14T02:00:00.000Z'}]}));
    const bindings = objects.flatMap(object => sources.map(source => ({id: `binding-${object.id}-${source.id}`, name: `${object.name} / ${source.name}绑定`, objectId: object.id, sourceId: source.id, sourceEntity: object.id, sourceKey: 'id', maintenanceLocation: source.id === 'platform' ? '平台内业务记录；由应用中心组织维护' : `${source.name}原系统允许的业务操作；由应用中心组织`, description: '业务含义对应示例；连接与技术转换由数据中心负责。', mappings: object.properties.map(property => ({propertyId: property.id, sourceField: property.key}))})));
    const actions = [{id: 'maintain-partner', name: '维护业务伙伴基本信息', key: 'maintain_partner', description: '只定义动作意义；此页不执行企业业务写。', objectId: 'partner', goal: '经授权维护规范名称', parameters: [{name: 'name', type: 'string', required: true, propertyId: 'partner-name'}], precondition: '业务伙伴处于有效状态，执行时重新核对事实和权限', expectedResult: '原维护系统记录已变更且读回结果相符', providerId: 'source-a', maintenanceTarget: '示例 A 系统允许的维护能力', confirmation: '引用企业执行授权与确认策略，不在本体确认本次执行', failureMeaning: '原维护系统未接受业务改变', unknownMeaning: '执行结果未知，需要应用中心查询核对后再决策', compensationMeaning: '只在原维护能力明确支持时由应用中心组织'}];
    const flows = [{id: 'partner-maintenance', name: '业务伙伴信息核对流程', key: 'partner_maintenance', description: '流程规范定义示例，没有启动业务任务。', objectId: 'partner', goal: '核对来源与维护信息', trigger: '人员提出明确维护需求', participants: '业务核对人员、被授权执行者', endCondition: '维护结果已核对', scope: '示例企业业务伙伴范围', exceptionPath: '事实不完整、权限不足或结果未知时等待核对', steps: [{id: 'check', name: '核对业务条件', kind: 'condition', actionId: '', condition: '业务状态有效且资料可用', nextIds: ['maintain'], inputs: '统一对象引用、来源事实', outputs: '核对结论'}, {id: 'maintain', name: '引用维护动作', kind: 'action', actionId: 'maintain-partner', condition: '授权与企业确认要求由应用中心组织核对', nextIds: [], inputs: '规范名称', outputs: '业务结果核对要求'}]}];
    const rules = objects.map(object => ({id: `rule-${object.id}-quantity`, name: `${object.name}数量约束`, objectId: object.id, kind: 'constraint', expression: 'quantity >= 0', propertyIds: [`${object.id}-quantity`], priority: 1, scope: '示例业务对象有效期间', exceptionCondition: '例外需要明确业务核对记录', description: '定义业务有效性，实际校验与计算由对应领域能力实施。'}));
    const identityRules = objects.map(object => ({id: `identity-${object.id}`, name: `${object.name}统一识别`, objectId: object.id, keys: [`${object.id}-name`], matchPolicy: '示例精确对应；真实识别规则需要逐项核对', mergeImpact: '核对来源身份与消费者引用；不合并或覆盖源系统事实', splitImpact: '核对新的统一对象引用与影响；不删除来源记录', description: '统一对象身份规则示例，不自动执行事实合并。'}));
    const valueRules = objects.flatMap(object => object.properties.map(property => ({id: `value-${property.id}`, name: `${object.name}${property.name}取值`, objectId: object.id, propertyId: property.id, authoritativeSourceId: property.key === 'status' ? 'platform' : 'source-a', prioritySources: ['source-a', 'source-b', 'platform'], condition: '权威来源可用且存在有效值', exceptionHandling: '来源失效或缺失时保留差异并等待专业核对，不静默回退', description: '仅定义采用值含义，不改变写入位置或权限。'})));
    const working = {objects, relations: [{id: 'partner-work', name: '业务伙伴参与业务事项', from: 'partner', to: 'work-item', direction: 'forward', cardinality: '1:n', condition: '存在明确业务参与依据', description: '关系含义；实际关联事实由数据中心提供。'}, {id: 'work-resource', name: '业务事项使用业务资源', from: 'work-item', to: 'resource', direction: 'forward', cardinality: 'n:n', condition: '存在业务使用依据', description: '业务构成关系示例。'}], actions, flows, bindings, rules, identityRules, valueRules};
    return {schemaVersion: 2, meta: {name: '企业业务本体', key: 'enterprise_business', description: '以业务对象为主线的一体工作台；完整 CRUD 与版本为模拟原型方案。'}, working, releases: [{version: '1.0', snapshot: clone(working), scope: '示例企业业务范围', note: '初始组合模型示例；发布粒度和兼容机制继续讨论。', publishedAt: '2026-10-14T01:00:00.000Z', simulated: true}], sources, semantics: SemanticState.createDemo(), archivedSemantics: [], review: null, logs: [], exceptions: [{id: 'exception-partner-quantity', objectId: 'partner', propertyId: 'partner-quantity', name: '业务伙伴数量来源差异', status: 'pending', sourceIds: ['source-a', 'source-b'], description: '权威来源为 8，其他来源为 11；核对结论不覆盖源事实。', resolution: null}], candidates: []};
  }

  return {clone, currentObject, createDemo, upsert, remove, upsertProperty, removeProperty, dependencies, validate, validateAppFlowRefs, checkRelease, publish, restore, objectHierarchy, objectLineage, entitySummary, queryObject, propose, updateCandidate, applyCandidate, rejectCandidate, resolveException};
});
