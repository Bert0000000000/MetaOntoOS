(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ApplicationState = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  // Local, reversible design simulation. ADR0007/0009 confirm responsibility and
  // version boundaries; these checks and execution policies remain prototype proposals.
  const clone = value => JSON.parse(JSON.stringify(value));
  const text = value => typeof value === 'string' ? value.trim() : '';
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  const time = () => new Date().toISOString();
  const blocked = (...errors) => ({ok: false, errors: errors.flat()});
  const success = extra => ({ok: true, errors: [], ...extra});
  const validState = state => object(state) && state.schemaVersion === 1 && ['apps', 'records', 'actions', 'tasks', 'feedback'].every(key => Array.isArray(state[key]));
  const find = (state, key, id) => validState(state) && Array.isArray(state[key]) ? state[key].find(item => object(item) && item.id === id) : null;
  const id = (items, prefix) => { let n = items.length + 1; while (items.some(item => item.id === `${prefix}-${n}`)) n++; return `${prefix}-${n}`; };
  const log = (item, event, detail) => item.history.push({event, detail, time: time(), simulated: true});
  const activeTask = task => task && task.status === '进行中';
  const finalAction = action => ['成功', '失败', '部分成功', '结果不明'].includes(action.status);
  const activeRefs = app => {
    const release = Array.isArray(app?.releases) && app.releases.find(item => item.version === app.activeVersion);
    return Array.isArray(release?.snapshot?.refs) ? release.snapshot.refs : [];
  };
  const businessContract = app => app?.status === 'published' && ['object', 'action'].every(kind => activeRefs(app).some(ref => ref?.kind === kind && ref.status === 'published'));

  function createDemo() {
    const draft = {name: '业务协作工作台', purpose: '协作处理业务伙伴资料核对与日常业务任务', audience: '业务人员与负责人', ai: '分析助手', refs: [
      {kind: 'object', id: 'partner', name: '业务伙伴', version: '1.0', status: 'published', scope: '示例企业业务范围'},
      {kind: 'relation', id: 'partner-work', name: '业务伙伴参与业务事项', version: '1.0', status: 'published', scope: '示例企业业务范围'},
      {kind: 'metric', id: 'active-count', name: '有效业务对象数', version: '1.0', status: 'published', scope: '示例企业业务范围'},
      {kind: 'action', id: 'maintain-partner', name: '维护业务伙伴基本信息', version: '1.0', status: 'published', scope: '示例企业业务范围'},
      {kind: 'flow', id: 'FLOW-000001', flowId: 'FLOW-000001', appId: 'operations', name: '业务伙伴信息核对流程', version: '1.0', status: 'published', scope: '示例企业业务范围'}
    ], pages: [
      {id: 'overview', name: '业务概览', type: 'dashboard', components: ['指标卡', '对象列表', '智能建议']},
      {id: 'records', name: '对象工作台', type: 'records', components: ['对象列表', '记录详情', '业务动作']}
    ]};
    const records = ['业务伙伴 A', '业务伙伴 B', '业务伙伴 C'].map((name, index) => ({
      id: `partner-${index + 1}`, name, status: index === 1 ? 'inactive' : 'active', amount: [12, 8, 16][index],
      sources: [
        {name: '示例 A 系统', value: [12, 8, 16][index], time: '2026-10-13 09:30', target: '示例 A 系统允许的维护能力'},
        {name: '示例 B 系统', value: [13, 9, 16][index], time: '2026-10-14 10:00', target: '示例 B 系统只读记录'}
      ], adoptedSource: '示例 A 系统', target: '示例 A 系统允许的维护能力'
    }));
    draft.flowRefs = [{flowId: 'FLOW-000001', version: '1.0'}]; draft.formRefs = [{formId: 'FORM-000001', version: '1.0'}];
    const formDraft = {name: '业务伙伴资料表单', key: 'partner-details', description: '关联共享业务伙伴定义', objectRef: clone(draft.refs[0]), fields: [{propertyId: 'name', name: '业务名称', type: 'string', required: true}]};
    const flowDraft = legacyFlowDraft(draft.refs.at(-1), draft.refs);
    flowDraft.key = 'partner-maintenance'; flowDraft.description = '应用内业务伙伴资料核对流程';
    flowDraft.formId = 'FORM-000001'; flowDraft.steps[1].formId = 'FORM-000001'; flowDraft.steps[1].kind = 'form';
    const scope = '示例企业业务范围', state = {schemaVersion: 1, apps: [{id: 'operations', name: draft.name, key: 'operations', audience: draft.audience, purpose: draft.purpose, status: 'published', draft,
      releases: [{version: '1.0', scope: '示例企业业务范围', snapshot: clone(draft), time: time()}], activeVersion: '1.0'}], records, actions: [],
      tasks: [{id: 'task-1', appId: 'operations', flowId: 'FLOW-000001', name: '业务伙伴资料核对', recordId: 'partner-1', input: '核对来源与维护信息', flowVersion: '1.0', step: '人工核对', status: '进行中', history: []}], feedback: [],
      forms: [{id: 'FORM-000001', appId: 'operations', key: formDraft.key, name: formDraft.name, status: 'published', draft: formDraft, versions: [{version: '1.0', snapshot: clone(formDraft), scope, time: time()}], history: []}],
      flows: [{id: 'FLOW-000001', appId: 'operations', key: flowDraft.key, name: flowDraft.name, status: 'published', draft: flowDraft, versions: ['1.0', '2.0'].map(version => {
        const snapshot = clone(flowDraft);
        if (version === '2.0') snapshot.steps.splice(2, 0, {id: 'source-check', name: '来源差异核对', kind: 'action', formId: '', actionId: '', condition: '保留来源差异依据'});
        return {version, snapshot, scope, time: time(), simulated: true};
      }), history: []}]};
    return state;
  }

  const resourceId = (items, prefix) => `${prefix}-${String(Math.max(0, ...items.map(item => Number(item.id?.match(new RegExp(`^${prefix}-(\\d+)$`))?.[1]) || 0)) + 1).padStart(6, '0')}`;
  const resourceVersion = (resource, version) => resource?.versions?.find(item => item.version === version);
  function legacyFlowDraft(ref, refs) {
    return {name: ref.name || '兼容业务流程', key: text(ref.id).toLowerCase().replace(/[^a-z0-9-]/g, '-') || 'legacy-flow', description: '旧示例流程的应用内兼容投影', goal: '核对业务资料', objectRefs: clone(refs.filter(item => item.kind === 'object' && item.status === 'published')), formId: '',
      steps: [{id: 'start', name: '开始', kind: 'start'}, {id: 'review', name: '人工核对', kind: 'action'}, {id: 'confirm', name: '业务确认', kind: 'action'}, {id: 'result', name: '执行核对', kind: 'action'}, {id: 'end', name: '完成', kind: 'end'}].map(step => ({formId: '', actionId: '', condition: '', ...step}))};
  }

  function upgrade(state) {
    if (!validState(state) || ('flows' in state && !Array.isArray(state.flows)) || ('forms' in state && !Array.isArray(state.forms))) return state;
    state.flows ||= []; state.forms ||= [];
    for (const app of state.apps) {
      if (!object(app)) continue;
      for (const [draft, historical] of [[app.draft, false], ...(app.releases || []).map(release => [release.snapshot, true])]) {
        if (!object(draft)) continue;
        if (!('formRefs' in draft)) draft.formRefs = [];
        if ('flowRefs' in draft) continue;
        const oldRefs = (draft.refs || []).filter(ref => ref.kind === 'flow');
        if (historical && oldRefs.length && !draft.legacy) draft.legacy = {refs: clone(draft.refs)};
        if (!historical && oldRefs.length && !draft.legacyFlowRefs) draft.legacyFlowRefs = clone(oldRefs);
        draft.flowRefs = [];
        for (const ref of oldRefs) {
          let flow = state.flows.find(item => item.appId === app.id && (item.id === ref.flowId || item.id === ref.id || item.legacy?.sourceId === (ref.id || ref.name)));
          const created = !flow;
          if (!flow) {
            const definition = legacyFlowDraft(ref, draft.refs || []), flowId = resourceId(state.flows, 'FLOW');
            while (state.flows.some(item => item.appId === app.id && item.key === definition.key)) definition.key += '-legacy';
            flow = {id: flowId, appId: app.id, key: definition.key, name: definition.name, status: 'draft', draft: definition, versions: [], history: [], legacy: {sourceId: ref.id || ref.name}};
            state.flows.push(flow);
          }
          if (ref.status === 'published' && text(ref.version) && !resourceVersion(flow, ref.version)) {
            flow.versions.push({version: ref.version, snapshot: legacyFlowDraft(ref, draft.refs || []), scope: ref.scope || '旧示例适用范围', time: '', legacy: true});
            if (created) flow.status = 'published';
          }
          draft.flowRefs.push({flowId: flow.id, version: ref.version});
          Object.assign(ref, {legacyId: ref.id, id: flow.id, flowId: flow.id, appId: app.id});
        }
      }
    }
    for (const task of state.tasks) {
      if (task.flowId) continue;
      const app = find(state, 'apps', task.appId || state.apps[0]?.id);
      if (!app) continue;
      const refs = [...(app.draft.flowRefs || []), ...(app.releases || []).flatMap(release => release.snapshot?.flowRefs || [])];
      const matches = [...new Set(refs.filter(ref => ref.version === task.flowVersion).map(ref => ref.flowId))];
      const unique = [...new Set(refs.map(ref => ref.flowId))];
      if (matches.length === 1 || unique.length === 1) task.flowId = matches[0] || unique[0];
      if (!task.appId) task.appId = app.id;
    }
    return state;
  }

  function draftErrors(draft) {
    if (!object(draft)) return ['请提供应用草稿。'];
    const errors = [];
    if (!['name', 'audience', 'purpose', 'ai'].every(key => text(draft[key]))) errors.push('请填写应用名称、使用人员、业务目的与 AI 能力。');
    if (!Array.isArray(draft.refs) || !Array.isArray(draft.pages)) return [...errors, '引用与页面必须是列表。'];
    if (['flowRefs', 'formRefs'].some(key => key in draft && !Array.isArray(draft[key]))) errors.push('应用内流程与表单的固定引用必须是列表。');
    if (draft.refs.some(ref => !object(ref) || !text(ref.kind) || !text(ref.name) || !text(ref.version) || !['published', 'draft', 'disabled', 'missing'].includes(ref.status))) errors.push('引用必须明确种类、名称、版本和可用状态。');
    if (draft.pages.some(page => !object(page) || !text(page.id) || !text(page.name) || !['dashboard', 'records', 'form', 'relations', 'task', 'detail'].includes(page.type) || !Array.isArray(page.components) || page.components.some(component => !text(component)))) errors.push('页面必须有标识、名称、类型与组件列表。');
    if (new Set(draft.pages.map(page => page?.id)).size !== draft.pages.length) errors.push('页面标识不能重复。');
    return errors;
  }

  function createApp(state, input) {
    if (!validState(state) || !object(input)) return blocked('应用状态或输入不可用。');
    if (!['name', 'key', 'audience', 'purpose'].every(key => text(input[key]))) return blocked('请填写应用名称、编码、使用人员和业务目的。');
    if (!/^[a-z][a-z0-9-]*$/.test(input.key) || state.apps.some(app => app.key === input.key)) return blocked('应用编码需要唯一的小写字母、数字与短横线。');
    upgrade(state);
    const draft = {name: text(input.name), audience: text(input.audience), purpose: text(input.purpose), refs: [], flowRefs: [], formRefs: [], pages: [], ai: '分析助手'};
    const app = {id: input.key, key: input.key, name: draft.name, audience: draft.audience, purpose: draft.purpose, status: 'draft', draft, releases: [], activeVersion: ''};
    state.apps.push(app); return app;
  }

  function saveDraft(state, appId, draft) {
    const app = find(state, 'apps', appId), errors = draftErrors(draft);
    if (!app) return blocked('应用不存在。');
    if (errors.length) return blocked(errors);
    upgrade(state); app.draft = clone(draft);
    if (!Array.isArray(app.draft.flowRefs)) app.draft.flowRefs = app.draft.refs.filter(ref => ref.kind === 'flow').map(ref => ({flowId: ref.flowId || ref.id, version: ref.version}));
    if (!Array.isArray(app.draft.formRefs)) app.draft.formRefs = [];
    return success();
  }

  function checkApp(state, appId) {
    upgrade(state);
    const app = find(state, 'apps', appId);
    if (!app) return {...blocked('应用不存在。'), checks: []};
    const errors = draftErrors(app.draft), draft = app.draft;
    if (errors.length) return {ok: false, errors, checks: [{name: '草稿完整', ok: false, detail: errors.join(' ')}]};
    const checks = [
      {name: '业务引用', ok: draft.refs.length > 0 && draft.refs.every(ref => ref.status === 'published'), detail: '所有引用须指向可用的已发布版本。'},
      {name: '应用页面', ok: draft.pages.length > 0, detail: '至少配置一个业务页面。'},
      {name: '业务动作入口', ok: draft.pages.some(page => page.components.includes('业务动作')), detail: '业务写动作需要应用统一组织的入口。'},
      ...[['flows', 'flowRefs', 'flowId', '应用内流程'], ['forms', 'formRefs', 'formId', '应用内表单']].map(([collection, refs, key, name]) => ({name, ok: Array.isArray(draft[refs]) && draft[refs].every(ref => {
        const resource = find(state, collection, ref?.[key]); return resource && !resource.deleted && resource.appId === app.id && resourceVersion(resource, ref.version);
      }), detail: '固定引用必须属于当前应用，资源与所选已发布版本需要可用。'}))
    ];
    checks.filter(check => !check.ok).forEach(check => errors.push(`${check.name}：${check.detail}`));
    return {ok: !errors.length, errors, checks};
  }

  function publish(state, appId, scope) {
    const result = checkApp(state, appId);
    if (!text(scope)) result.errors.push('请明确发布的生效范围。');
    if (result.errors.length) return blocked(result.errors);
    const app = find(state, 'apps', appId), version = `${app.releases.length + 1}.0`;
    const snapshot = clone(app.draft);
    snapshot.refs = snapshot.refs.filter(ref => ref.kind !== 'flow').concat(snapshot.flowRefs.map(ref => {
      const flow = find(state, 'flows', ref.flowId), published = resourceVersion(flow, ref.version);
      return {kind: 'flow', id: flow.id, flowId: flow.id, appId: flow.appId, name: published.snapshot.name, version: ref.version, status: 'published', scope: published.scope};
    }));
    app.releases.push({version, scope: text(scope), snapshot, time: time()});
    app.activeVersion = version; app.status = 'published';
    for (const key of ['name', 'purpose', 'audience']) app[key] = app.draft[key];
    return success({version});
  }

  function manageRelease(state, appId, operation, version) {
    upgrade(state);
    const app = find(state, 'apps', appId);
    if (!app) return blocked('应用不存在。');
    if (operation === 'disable') { app.status = 'disabled'; return success(); }
    if (operation !== 'rollback') return blocked('请选择停用或回退版本。');
    const release = app.releases.find(item => item.version === version);
    if (!release) return blocked('回退版本不存在。');
    app.activeVersion = release.version; app.status = 'published';
    for (const key of ['name', 'purpose', 'audience']) app[key] = release.snapshot[key];
    return success();
  }

  const listResources = (state, appId, collection, onlyPublished) => {
    upgrade(state); return Array.isArray(state?.[collection]) ? state[collection].filter(item => item.appId === appId && !item.deleted && (!onlyPublished || item.versions.length > 0)) : [];
  };
  const listFlows = (state, appId, onlyPublished = false) => listResources(state, appId, 'flows', onlyPublished);
  const listForms = (state, appId, onlyPublished = false) => listResources(state, appId, 'forms', onlyPublished);
  function sharedObject(state, appId, ref) {
    return object(ref) && text(ref.id) && text(ref.name) && text(ref.version) && ref.status === 'published' && find(state, 'apps', appId)?.draft.refs.some(item => item.kind === 'object' && item.status === 'published' && item.id === ref.id && item.version === ref.version);
  }
  function resourceErrors(state, appId, collection, draft, publishing = false) {
    if (!object(draft) || !text(draft.name) || !/^[a-z][a-z0-9-]*$/.test(text(draft.key))) return ['请填写资源名称与应用内唯一编码。'];
    const errors = [];
    if (collection === 'forms') {
      if (!sharedObject(state, appId, draft.objectRef)) errors.push('表单只能关联当前应用采用的已发布共享对象，不能复制或改变对象归属。');
      if (!Array.isArray(draft.fields) || draft.fields.some(field => !object(field) || !text(field.propertyId) || !text(field.name) || !text(field.type) || typeof field.required !== 'boolean')) errors.push('表单字段需要共享属性标识、名称、类型与必填说明。');
      else if (new Set(draft.fields.map(field => field.propertyId)).size !== draft.fields.length) errors.push('表单字段不能重复。');
    } else {
      if (!Array.isArray(draft.objectRefs) || draft.objectRefs.some(ref => !sharedObject(state, appId, ref))) errors.push('流程只能关联已发布的共享对象定义。');
      else if (publishing && !draft.objectRefs.length) errors.push('发布流程前请关联已发布共享对象。');
      const ownForm = formId => { const form = find(state, 'forms', formId); return form && !form.deleted && form.appId === appId && (!publishing || form.versions.length > 0); };
      if (draft.formId && !ownForm(draft.formId)) errors.push('流程表单必须是本应用内可用的表单；发布时需有已发布版本。');
      if (!Array.isArray(draft.steps) || !draft.steps.length || draft.steps.some(step => !object(step) || !text(step.id) || !text(step.name) || !['start', 'form', 'action', 'end'].includes(step.kind))) errors.push('流程至少需要一个有名称的线性步骤，步骤类型为开始、表单、动作或结束。');
      else {
        if (new Set(draft.steps.map(step => step.id)).size !== draft.steps.length) errors.push('步骤标识不能重复。');
        for (const step of draft.steps) {
          if ((step.formId && !ownForm(step.formId)) || (step.kind === 'form' && !ownForm(step.formId || draft.formId))) errors.push(`${step.name}：表单步骤需要本应用的表单。`);
          if (step.actionId && !find(state, 'apps', appId).draft.refs.some(ref => ref.kind === 'action' && ref.id === step.actionId && ref.status === 'published')) errors.push(`${step.name}：动作引用需要已发布共享业务动作。`);
        }
      }
    }
    return errors;
  }
  function saveResource(state, appId, input, resourceIdValue, collection) {
    if (!validState(state) || !find(state, 'apps', appId) || !object(input)) return blocked('请先创建业务应用，再在该应用中管理流程和表单。');
    upgrade(state);
    const current = resourceIdValue && find(state, collection, resourceIdValue);
    if (resourceIdValue && (!current || current.deleted || current.appId !== appId)) return blocked('资源不存在、已删除或不属于当前应用。');
    if ((input.id && input.id !== current?.id) || (input.appId && input.appId !== appId)) return blocked('资源全局 ID 与所属应用不可修改。');
    const source = object(input.draft) ? input.draft : input;
    const draft = collection === 'flows' ? {name: text(source.name), key: text(source.key), description: text(source.description), goal: text(source.goal), objectRefs: source.objectRefs ?? [], formId: source.formId || '', steps: source.steps ?? []}
      : {name: text(source.name), key: text(source.key), description: text(source.description), objectRef: source.objectRef, fields: source.fields ?? []};
    const errors = resourceErrors(state, appId, collection, draft);
    if (state[collection].some(item => !item.deleted && item.appId === appId && item.key === draft.key && item.id !== current?.id)) errors.push('资源编码在当前应用内已存在。');
    if (errors.length) return blocked(errors);
    const resource = current || {id: resourceId(state[collection], collection === 'flows' ? 'FLOW' : 'FORM'), appId, versions: [], history: []};
    Object.assign(resource, {key: draft.key, name: draft.name, status: 'draft', draft: clone(draft)});
    log(resource, current ? '保存资源草稿' : '创建应用内资源', 'ID 与所属应用固定；共享本体定义继续由本体管理。');
    if (!current) state[collection].push(resource);
    return resource;
  }
  const saveFlow = (state, appId, input, flowId = '') => saveResource(state, appId, input, flowId, 'flows');
  const saveForm = (state, appId, input, formId = '') => saveResource(state, appId, input, formId, 'forms');
  function publishResource(state, appId, resourceIdValue, scope, collection) {
    upgrade(state); const resource = find(state, collection, resourceIdValue);
    if (!resource || resource.deleted || resource.appId !== appId || !text(scope)) return blocked('资源需要属于当前应用，并明确发布范围。');
    const errors = resourceErrors(state, appId, collection, resource.draft, true);
    if (errors.length) return blocked(errors);
    const version = `${Math.max(0, ...resource.versions.map(item => parseInt(item.version, 10) || 0)) + 1}.0`;
    resource.versions.push({version, snapshot: clone(resource.draft), scope: text(scope), time: time()}); resource.status = 'published';
    log(resource, '发布资源', `发布 ${version}；应用与本体的引用版本需要分别明确采用。`); return success({version});
  }
  const publishFlow = (state, appId, flowId, scope) => publishResource(state, appId, flowId, scope, 'flows');
  const publishForm = (state, appId, formId, scope) => publishResource(state, appId, formId, scope, 'forms');
  function removeResource(state, appId, resourceIdValue, collection) {
    upgrade(state); const resource = find(state, collection, resourceIdValue), errors = [], key = collection === 'flows' ? 'flowId' : 'formId';
    if (!resource || resource.deleted || resource.appId !== appId) return blocked('资源不存在、已删除或不属于当前应用。');
    if (resource.externalReferences?.length) errors.push('资源仍被本体编排或其他外部定义引用。');
    if (state.apps.some(app => app.releases.some(release => (release.snapshot[`${collection === 'flows' ? 'flow' : 'form'}Refs`] || []).some(ref => ref[key] === resource.id)))) errors.push('已有应用发布快照采用此资源，请保留其固定版本。');
    if (collection === 'flows' && state.tasks.some(task => activeTask(task) && task.flowId === resource.id)) errors.push('已有运行任务使用此流程。');
    if (collection === 'forms' && state.flows.some(flow => !flow.deleted && [flow.draft, ...flow.versions.map(version => version.snapshot)].some(draft => draft.formId === resource.id || draft.steps.some(step => step.formId === resource.id)))) errors.push('已有流程草稿或发布版本关联此表单。');
    if (errors.length) return blocked(...errors, '解除可解除的依赖后才能软删除；已发生历史与发布快照继续保留。');
    resource.deleted = true; log(resource, '软删除资源', '目录停止显示，保留资源 ID、发布版本与历史。'); return success();
  }
  const removeFlow = (state, appId, flowId) => removeResource(state, appId, flowId, 'flows');
  const removeForm = (state, appId, formId) => removeResource(state, appId, formId, 'forms');

  function paramsErrors(kind, params) {
    if (!object(params) || Object.keys(params).some(key => !['name', 'status', 'amount'].includes(key))) return ['只支持名称、状态与示例数量参数。'];
    const errors = [];
    if (['name', 'status'].some(key => key in params && !text(params[key]))) errors.push('名称与状态不能留空。');
    if ('amount' in params && (typeof params.amount !== 'number' || !Number.isFinite(params.amount) || params.amount < 0)) errors.push('示例数量须为非负有限数值。');
    if (kind === 'create' && !text(params.name)) errors.push('新增记录需要名称。');
    if (kind === 'update' && !Object.keys(params).length) errors.push('修改动作需要至少一个参数。');
    return errors;
  }

  function proposeAction(state, input) {
    if (!validState(state) || !object(input)) return blocked('动作状态或输入不可用。');
    const app = find(state, 'apps', input.appId), record = find(state, 'records', input.recordId);
    if (!app || app.status !== 'published') return blocked('应用未发布或已经停用。');
    if (!businessContract(app)) return blocked('当前生效应用快照需要已发布的业务对象与动作契约，才能组织业务写入。');
    if (!['update', 'create', 'archive'].includes(input.kind) || !['人员', '流程', 'AI'].includes(input.origin) || !['manual', 'preauthorized'].includes(input.policy)) return blocked('动作、发起方或确认策略无效。');
    if (input.kind !== 'create' && !record) return blocked('业务记录不存在。');
    const errors = paramsErrors(input.kind, input.params);
    if ('target' in input && !text(input.target)) errors.push('请明确实际写入位置。');
    if (errors.length) return blocked(errors);
    const action = {id: id(state.actions, 'action'), appId: input.appId, recordId: input.recordId || '', kind: input.kind, origin: input.origin, params: clone(input.params), policy: input.policy,
      target: text(input.target) || record?.target || '平台业务记录', status: '待核对', checked: null, confirmed: false, applied: false, results: [], history: []};
    log(action, '提出动作', `${action.origin}提出${action.kind}，尚未写入业务记录。`); state.actions.push(action); return action;
  }

  const signature = (state, action) => JSON.stringify({appId: action.appId, recordId: action.recordId, kind: action.kind, origin: action.origin, params: action.params, policy: action.policy, target: action.target, record: find(state, 'records', action.recordId)});
  function reviewAction(state, actionId, input) {
    const action = find(state, 'actions', actionId);
    if (!action || finalAction(action)) return blocked('动作不存在或已产生执行结果，不能重新核对后直接重试。');
    if (!object(input) || input.role !== 'editor' || typeof input.available !== 'boolean' || typeof input.precondition !== 'boolean') return blocked('需要有维护权限的人员明确核对可用性和业务条件。');
    const app = find(state, 'apps', action.appId), errors = paramsErrors(action.kind, action.params);
    if (!app || app.status !== 'published') errors.push('应用不可用。');
    if (!businessContract(app)) errors.push('当前生效快照缺少可用的业务对象或动作契约。');
    if (!input.available) errors.push('实际提供者或写入位置不可用。');
    if (!input.precondition) errors.push('业务前置条件未满足。');
    action.checked = {...input, signature: signature(state, action)}; action.confirmed = false;
    action.status = errors.length ? '待核对' : action.policy === 'manual' ? '待确认' : '可执行';
    log(action, '核对动作', errors.length ? errors.join(' ') : '维护权限、提供者可用性与业务条件已核对。');
    return errors.length ? blocked(errors) : success();
  }

  function approveAction(state, actionId) {
    const action = find(state, 'actions', actionId);
    if (!action || action.status !== '待确认' || !businessContract(find(state, 'apps', action.appId)) || !action.checked?.available || !action.checked?.precondition || action.checked.signature !== signature(state, action)) return blocked('需要先完成当次动作核对，才能人工确认。');
    action.confirmed = true; action.status = '可执行'; log(action, '人工确认', '确认本次参数、写入位置与执行影响。'); return success();
  }

  function applyFact(state, action, request = action) {
    if (action.applied) return;
    let record;
    if (request.kind === 'create') {
      record = {id: id(state.records, 'partner'), name: request.params.name, status: request.params.status || 'active', amount: request.params.amount ?? 0, sources: [], adoptedSource: '平台业务记录', target: request.target};
      state.records.push(record); action.recordId = record.id;
    } else {
      record = find(state, 'records', request.recordId);
      if (request.kind === 'archive') record.status = '已归档';
      else Object.assign(record, request.params);
    }
    if (request.kind === 'create' || (request.kind === 'update' && 'amount' in request.params)) {
      const source = record.sources.find(item => item.target === request.target);
      if (source) Object.assign(source, {value: record.amount, time: time()});
      else if (request.kind === 'create') record.sources.push({name: '平台业务记录', value: record.amount, time: time(), target: request.target});
    }
    action.applied = true;
  }

  function executeAction(state, actionId, scenario = 'success', role = 'editor') {
    const action = find(state, 'actions', actionId), app = action && find(state, 'apps', action.appId);
    if (!action || action.status !== '可执行') return blocked('动作尚未可执行或已有执行结果；结果不明时须先核对结果。');
    if (!['success', 'failure', 'partial', 'unknown'].includes(scenario)) return blocked('执行模拟场景无效。');
    if (!businessContract(app)) return blocked('当前生效快照缺少可用的业务对象或动作契约，不能执行写入。');
    if (role !== 'editor' || !app || app.status !== 'published' || !action.checked?.available || !action.checked?.precondition || action.checked.role !== 'editor' || action.checked.signature !== signature(state, action)) return blocked('当次维护权限、可用性、业务条件或核对内容已经失效。');
    if (action.policy === 'manual' && !action.confirmed) return blocked('本次动作需要人工确认。');
    action.executionRequest = clone({kind: action.kind, recordId: action.recordId, params: action.params, target: action.target});
    action.status = {success: '成功', failure: '失败', partial: '部分成功', unknown: '结果不明'}[scenario];
    const detail = scenario === 'partial' ? '异常回执示例：需分别确认各项结果，并取得补偿授权；本轮未执行补偿。' : scenario === 'unknown' ? '响应结果不明，须查询核对，禁止直接重试。' : `模拟执行${action.status}。`;
    action.results.push({kind: 'execution', outcome: scenario, target: action.target, detail, time: time(), simulated: true});
    if (scenario === 'success') applyFact(state, action);
    log(action, '执行结果', detail);
    return success();
  }

  function reconcileAction(state, actionId, outcome) {
    const action = find(state, 'actions', actionId);
    if (!action || action.status !== '结果不明' || !['success', 'failure'].includes(outcome)) return blocked('只能对结果不明的动作查询成功或失败结果。');
    const request = action.executionRequest;
    if (!request || (request.kind !== 'create' && !find(state, 'records', request.recordId))) return blocked('原执行请求或业务记录不可用，不能确认写入结果。');
    action.results.push({kind: 'query', outcome, target: request.target, time: time(), simulated: true});
    if (outcome === 'success') applyFact(state, action, request);
    action.status = outcome === 'success' ? '成功' : '失败'; log(action, '核对执行结果', `本地模拟查询确认${action.status}，没有再次发起写入。`); return success();
  }

  function startTask(state, input) {
    if (!validState(state) || !object(input)) return blocked('任务状态或输入不可用。');
    upgrade(state);
    const app = find(state, 'apps', input.appId);
    if (!app || app.status !== 'published' || !find(state, 'records', input.recordId) || !text(input.name)) return blocked('任务需要可用应用、业务记录和任务名称。');
    const refs = app.releases.find(release => release.version === app.activeVersion)?.snapshot.flowRefs || [];
    const candidates = refs.filter(ref => (!input.flowId || ref.flowId === input.flowId) && (!input.flowVersion || ref.version === input.flowVersion));
    if (candidates.length !== 1) return blocked('请选择当前生效应用快照固定采用的唯一流程 ID 与版本。');
    const ref = candidates[0], flow = find(state, 'flows', ref.flowId), version = resourceVersion(flow, ref.version);
    if (!flow || flow.deleted || flow.appId !== app.id || !version) return blocked('启动流程需要属于当前应用且所选版本已经发布。');
    const task = {id: id(state.tasks, 'task'), appId: app.id, flowId: flow.id, name: text(input.name), recordId: input.recordId, input: text(input.input), flowVersion: ref.version, step: version.snapshot.steps.find(step => step.name === '人工核对')?.name || version.snapshot.steps[0].name, status: '进行中', history: []};
    log(task, '开始任务', `锁定启动流程版本 ${task.flowVersion}。`); state.tasks.push(task); return task;
  }

  function advanceTask(state, taskId, operation, actionId) {
    const task = find(state, 'tasks', taskId);
    if (!activeTask(task)) return blocked('任务不存在或已经结束。');
    if (!['ai', 'accept-ai', 'advance', 'cancel', 'timeout'].includes(operation)) return blocked('任务操作无效。');
    if (operation === 'ai') { task.aiResult = '建议核对两份来源差异，再确认业务动作。'; task.aiAccepted = false; }
    if (operation === 'accept-ai') { if (!task.aiResult) return blocked('请先取得 AI 建议。'); task.aiAccepted = true; }
    if (operation === 'advance') {
      const action = find(state, 'actions', actionId);
      if (!action || action.appId !== task.appId || action.recordId !== task.recordId || action.status !== '成功') return blocked('只有本任务对应业务动作核对成功后，才能推进任务。');
      task.actionId = action.id; task.step = '业务完成'; task.status = '已完成';
    }
    if (operation === 'cancel') task.status = '已取消';
    if (operation === 'timeout') task.status = '已超时';
    log(task, operation, operation === 'ai' || operation === 'accept-ai' ? 'AI 分析与采纳只记录建议，不推进业务任务。' : `任务${task.status}。`); return success();
  }

  function migrationImpact(state, taskId, targetVersion, position) {
    upgrade(state);
    const task = find(state, 'tasks', taskId), errors = [];
    if (!activeTask(task)) errors.push('只有进行中的任务可以明确迁移。');
    const flow = task && find(state, 'flows', task.flowId), target = resourceVersion(flow, targetVersion);
    if (!flow || flow.deleted || flow.appId !== task?.appId || !target || task?.flowVersion === targetVersion) errors.push('目标必须是当前任务所属流程的另一已发布版本。');
    if (!text(position) || !target?.snapshot.steps.some(step => step.id === position || step.name === position)) errors.push('请明确目标流程版本中真实存在的衔接位置。');
    const details = task ? {flowId: task.flowId, fromVersion: task.flowVersion, targetVersion, position, recordId: task.recordId, actionId: task.actionId || '', retainedHistory: task.history.length,
      changes: ['仅改变流程版本与当前位置。', '历史记录、已发起动作与业务事实保持原样。', '迁移失败保留原流程版本与位置。']} : null;
    return {ok: !errors.length, errors, details};
  }

  function migrateTask(state, taskId, targetVersion, position, scenario = 'success') {
    const result = migrationImpact(state, taskId, targetVersion, position);
    if (!result.ok) return result;
    if (!['success', 'failure'].includes(scenario)) return blocked('迁移模拟场景无效。');
    const task = find(state, 'tasks', taskId);
    if (scenario === 'failure') { log(task, '迁移失败', `保持流程 ${task.flowVersion} 与 ${task.step}。`); return blocked('模拟迁移失败，保留原流程版本与位置。'); }
    task.flowVersion = targetVersion; task.step = position; log(task, '明确迁移', `核对影响后迁移到 ${targetVersion} / ${position}。`); return success({details: result.details});
  }

  function addFeedback(state, input) {
    if (!validState(state) || !object(input) || !find(state, 'apps', input.appId) || !text(input.body) || !['AI', 'ONTO', 'DATA', 'APP'].includes(input.center)) return blocked('反馈需要应用、内容与对应专业中心。');
    const task = input.taskId && find(state, 'tasks', input.taskId);
    if (input.taskId && (!task || task.appId !== input.appId)) return blocked('反馈任务与应用不匹配。');
    const entry = {id: id(state.feedback, 'feedback'), appId: input.appId, taskId: input.taskId || '', body: text(input.body), center: input.center, time: time(), localOnly: true};
    state.feedback.push(entry); return entry;
  }

  return {clone, createDemo, upgrade, createApp, saveDraft, checkApp, publish, publishApp: publish, manageRelease, saveFlow, publishFlow, removeFlow, listFlows, saveForm, publishForm, removeForm, listForms, proposeAction, reviewAction, approveAction, executeAction, reconcileAction, startTask, advanceTask, migrationImpact, migrateTask, addFeedback};
});
