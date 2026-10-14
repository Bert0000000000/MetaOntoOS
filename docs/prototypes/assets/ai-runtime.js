(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AIRuntime = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const supportedDsh = ['0.2.1-alpha.2'];
  const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const list = value => Array.isArray(value) ? value : [];
  const words = value => Array.isArray(value) ? value.map(String).map(item => item.trim()).filter(Boolean)
    : typeof value === 'string' ? value.split(/[\n,，]/).map(item => item.trim()).filter(Boolean) : [];
  const text = value => typeof value === 'string' ? value.trim() : '';
  const now = context => context.now || new Date().toISOString();
  const unique = values => [...new Set(values)];
  function requireValue(condition, message) { if (!condition) throw new Error(message); }
  function resultFailure(state, message, details) { return { ok: false, state, message, ...(details ? { details } : {}) }; }
  function nextId(state, prefix) {
    const taken = new Set(['resources', 'teams', 'records', 'loads', 'tasks', 'evaluationSets', 'evaluations'].flatMap(key => list(state[key]).map(item => item.id)));
    let counter = Number(state.revision || 0) + 1;
    while (taken.has(prefix + '-' + counter)) counter++;
    return prefix + '-' + counter;
  }
  function sourceCheck(context) {
    requireValue(context.scene !== 'denied', '没有读取或调用授权，未读取配置内容');
    requireValue(context.scene !== 'sourceUnavailable', 'AI 中心配置来源不可用，未读取配置内容');
  }
  function resourceAccess(id, context) {
    requireValue(!list(context.deniedResourceIds).includes(id), '资源无读取授权：' + id);
    requireValue(!Array.isArray(context.allowedResourceIds) || context.allowedResourceIds.includes(id), '资源不在允许范围：' + id);
  }
  function versionConfig(record, version) {
    if (!Number.isInteger(version) || version < 1) return null;
    const history = list(record.history).find(item => item.version === version);
    return history && history.config ? history.config : record.version === version && record.published ? record.published : null;
  }
  function resolveResource(state, ref, context) {
    requireValue(ref && text(ref.id) && Number.isInteger(ref.version) && ref.version > 0, '资源引用必须包含明确标识与版本');
    resourceAccess(ref.id, context);
    const record = list(state.resources).find(item => item.id === ref.id);
    requireValue(record, '资源缺失：' + ref.id + '@' + ref.version);
    requireValue(record.status === 'active', '资源未启用或未发布：' + ref.id);
    requireValue(!record.availability || record.availability === 'available', '资源不可用或待检查：' + ref.id);
    const config = versionConfig(record, ref.version);
    requireValue(config, '资源版本缺失：' + ref.id + '@' + ref.version);
    return { id: record.id, name: record.name, type: record.type, version: ref.version, config: clone(config) };
  }
  function collectResources(state, refs, context) {
    const resources = [], issues = [], missing = [], visited = new Set(), stack = new Set(), versions = new Map();
    function visit(ref) {
      const key = ref && ref.id + '@' + ref.version;
      if (stack.has(key)) { issues.push('资源依赖循环：' + key); return; }
      if (visited.has(key)) return;
      visited.add(key);
      try {
        const resource = resolveResource(state, ref, context);
        if (versions.has(resource.id) && versions.get(resource.id) !== resource.version) issues.push('同一成员资源版本冲突：' + resource.id);
        versions.set(resource.id, resource.version);
        resources.push(resource);
        stack.add(key);
        list(resource.config.dependencies).forEach(visit);
        stack.delete(key);
      } catch (error) {
        issues.push(error.message);
        const record = list(state.resources).find(item => ref && item.id === ref.id);
        missing.push({ id: ref && ref.id, version: ref && ref.version, type: record ? record.type : String(ref && ref.id).startsWith('skill') ? 'skill' : 'unknown' });
      }
    }
    list(refs).forEach(visit);
    return { resources, issues: unique(issues), missing };
  }
  function scopeAllows(grants, scope) {
    return words(grants).some(grant => grant === '*' || grant === 'all' || grant === scope || scope.startsWith(grant + '.'));
  }
  function contextScopes(context) {
    return context.allowedScopes !== undefined ? words(context.allowedScopes) : context.scopes !== undefined ? words(context.scopes) : context.objectScope !== undefined ? words(context.objectScope) : null;
  }
  function liveDocumentIssues(state, knowledgeId, document, employeeScopes, context) {
    const record = list(state.resources).find(resource => resource.id === knowledgeId);
    const configs = record ? [record.published, record.draft].filter(config => config && Array.isArray(config.documents)) : [];
    const issues = [];
    for (const config of configs) {
      const current = config.documents.find(item => item.id === document.id);
      if (!current) { issues.push('当前资料来源已移除：' + document.id); continue; }
      if (['disabled', 'expired'].includes(current.status) || current.sourceStatus === 'unavailable' || !current.source || !current.content) issues.push('当前资料来源不可用：' + document.id);
      if (current.expires && Number.isFinite(Date.parse(current.expires)) && Date.parse(current.expires) < Date.parse(now(context))) issues.push('当前资料已过期：' + document.id);
      for (const scope of words(current.scope)) {
        if (employeeScopes && !scopeAllows(employeeScopes, scope) || contextScopes(context) !== null && !scopeAllows(contextScopes(context), scope)) issues.push('当前资料范围无授权：' + document.id);
      }
    }
    return unique(issues);
  }
  function dshConfiguration(state, context) {
    const record = list(state.resources).find(item => item.id === 'dsh-platform') || list(state.resources).find(item => item.type === 'dsh');
    requireValue(record, 'dsh 适配配置缺失');
    const dsh = resolveResource(state, { id: record.id, version: context.dshVersion || record.version }, context);
    return dsh;
  }
  function checkPlan(config) {
    const issues = [], members = list(config.members), steps = list(config.taskPlan);
    if (!text(config.goal)) issues.push('团队目标缺失');
    if (!members.length) issues.push('团队没有数字员工成员');
    if (unique(members.map(item => item.employeeId)).length !== members.length) issues.push('团队成员重复');
    if (!members.some(item => item.employeeId === config.leadId)) issues.push('负责人不在团队成员中');
    for (const member of members) {
      if (!member.employeeId || !Number.isInteger(member.version) || member.version < 1) issues.push('员工引用必须包含标识与明确版本');
      if (!text(member.role)) issues.push('成员职责缺失：' + member.employeeId);
    }
    const byId = new Map(steps.map(item => [item.id, item]));
    if (byId.size !== steps.length) issues.push('子任务标识重复');
    const visiting = new Set(), visited = new Set();
    function visit(id) {
      if (visiting.has(id)) { issues.push('子任务依赖循环：' + id); return; }
      if (visited.has(id) || !byId.has(id)) return;
      visiting.add(id);
      list(byId.get(id).blockedBy).forEach(visit);
      visiting.delete(id); visited.add(id);
    }
    steps.forEach(step => {
      if (!text(step.id) || !text(step.subject)) issues.push('子任务标识或标题缺失');
      if (step.employeeId && !members.some(member => member.employeeId === step.employeeId)) issues.push('子任务指派员工不在团队：' + step.id);
      list(step.blockedBy).forEach(id => { if (!byId.has(id)) issues.push('前置子任务缺失：' + id); });
      visit(step.id);
    });
    return unique(issues);
  }
  function makeMember(state, definition, dsh, globalIssues, context, index, hostKey) {
    const member = { employeeId: definition.employeeId, employeeVersion: definition.version, name: definition.employeeId,
      role: definition.role || '', hostMemberId: null, hostSessionId: null, hostCreated: false,
      plannedHostMemberId: 'dsh-member:' + hostKey + ':' + definition.employeeId,
      plannedHostSessionId: 'dsh-session:' + hostKey + ':' + definition.employeeId, status: 'failed', readStatus: 'failed',
      compatibilityStatus: 'unchecked', configStatus: 'not-applied', model: null, knowledge: [], methods: [], tools: [], skills: [], issues: clone(globalIssues) };
    let employee;
    try {
      employee = resolveResource(state, { id: definition.employeeId, version: definition.version }, context);
      requireValue(employee.type === 'employee', '成员引用不是数字员工：' + definition.employeeId);
    } catch (error) {
      member.issues.push(error.message);
      return { member, resources: [] };
    }
    const config = employee.config;
    member.name = employee.name;
    member.readStatus = 'read';
    member.instructions = config.instructions || '';
    member.job = config.job || '';
    member.responsibilities = clone(list(config.responsibilities));
    member.identityRef = config.identityRef || null;
    member.objectScope = words(config.objectScope);
    member.outputSchema = clone(config.outputSchema || {});
    if (!member.identityRef || list(context.deniedIdentityRefs).includes(member.identityRef) || context.identityValid === false) member.issues.push('执行身份缺失或无效');
    if (!member.objectScope.length) member.issues.push('员工对象范围缺失');
    if (dsh && dsh.config.objectScope !== undefined && member.objectScope.some(scope => !scopeAllows(dsh.config.objectScope, scope))) member.issues.push('员工对象范围超出宿主允许范围');
    if (!config.outputSchema || typeof config.outputSchema !== 'object') member.issues.push('员工输出结构缺失');
    const dependencies = collectResources(state, config.dependencies, context);
    member.issues.push(...dependencies.issues);
    const resources = [employee, ...dependencies.resources];
    const directModels = dependencies.resources.filter(resource => resource.type === 'model' && list(config.dependencies).some(ref => ref.id === resource.id));
    member.model = clone(directModels[0] || dependencies.resources.find(resource => resource.type === 'model') || null);
    if (!member.model) member.issues.push('员工没有可用模型配置');
    member.knowledge = clone(dependencies.resources.filter(resource => resource.type === 'knowledge'));
    member.methods = clone(dependencies.resources.filter(resource => resource.type === 'method'));
    member.knowledge.forEach(knowledge => list(knowledge.config.documents).forEach(document => {
      const scopes = words(document.scope);
      const currentIssues = liveDocumentIssues(state, knowledge.id, document, member.objectScope, context);
      member.issues.push(...currentIssues);
      if (currentIssues.length || scopes.some(scope => !scopeAllows(member.objectScope, scope) || contextScopes(context) !== null && !scopeAllows(contextScopes(context), scope))) {
        member.issues.push('知识资料原文不可读取：' + document.id);
        document.content = null; document.chunks = [];
        const snapshotResource = resources.find(resource => resource.id === knowledge.id);
        if (snapshotResource) list(snapshotResource.config.documents).filter(item => item.id === document.id).forEach(item => { item.content = null; item.chunks = []; });
      }
      if (!document.content || !document.source || document.status === 'disabled' || document.status === 'expired') member.issues.push('知识资料原文或来源不可用：' + document.id);
      if (document.expires && Number.isFinite(Date.parse(document.expires)) && Date.parse(document.expires) < Date.parse(now(context))) member.issues.push('知识资料已过期：' + document.id);
    }));
    const services = dependencies.resources.filter(resource => resource.type === 'mcp');
    const allowedTools = words(config.allowedTools);
    allowedTools.forEach(id => {
      let found;
      for (const service of services) {
        const tool = list(service.config.tools).find(item => item.id === id);
        if (tool) { found = { ...clone(tool), serviceId: service.id, serviceVersion: service.version }; break; }
      }
      if (!found || found.status && found.status !== 'active') member.issues.push('工具缺失或停用：' + id);
      else if (dsh && Array.isArray(dsh.config.allowedTools) && !dsh.config.allowedTools.includes(id)) member.issues.push('工具超出宿主允许范围：' + id);
      else if (list(context.deniedTools).includes(id) || Array.isArray(context.allowedTools) && !context.allowedTools.includes(id)) member.issues.push('工具调用未授权：' + id);
      else {
        const liveService = state.resources.find(resource => resource.id === found.serviceId);
        const liveTool = liveService && liveService.published && list(liveService.published.tools).find(tool => tool.id === id);
        if (!liveTool || liveTool.status && liveTool.status !== 'active') member.issues.push('当前工具已停用或移除：' + id);
        else if (liveTool.version !== found.version) member.issues.push('提供方工具契约版本已变化：' + id);
        else if (words(liveTool.scope).some(scope => !scopeAllows(member.objectScope, scope) || contextScopes(context) !== null && !scopeAllows(contextScopes(context), scope))) member.issues.push('当前工具作用范围无授权：' + id);
        else member.tools.push(found);
      }
    });
    const hostCompatible = dsh && supportedDsh.includes(dsh.config.componentVersion) && context.scene !== 'incompatible';
    const hasSkillHost = dsh && words(dsh.config.enabledCapabilities).some(item => ['skill', 'skills'].includes(item.toLowerCase()));
    dependencies.resources.filter(resource => resource.type === 'skill').forEach(skill => {
      const entry = { id: skill.id, version: skill.version, summary: skill.config.instructions || '', summaryStatus: 'discovered',
        contentStatus: 'not-loaded', content: null, resourceBase: 'ai-resource://' + encodeURIComponent(skill.id) + '@' + skill.version + '/', files: [] };
      const compatible = hostCompatible && hasSkillHost && (list(skill.config.compatible).includes(dsh.config.componentVersion) || list(skill.config.compatible).includes('*'));
      const files = list(skill.config.files);
      const full = files.find(file => file.path === 'SKILL.md' && text(file.content));
      const unsafePath = files.some(file => !text(file.path) || /^[\\/]|^[A-Za-z]:/.test(file.path) || file.path.split(/[\\/]/).includes('..'));
      const extraTools = words(skill.config.allowedTools).filter(id => !allowedTools.includes(id) || !member.tools.some(tool => tool.id === id));
      if (!compatible) { entry.contentStatus = 'incompatible'; member.issues.push('SKILL 与宿主不兼容或未启用：' + skill.id); }
      else if (!full || unsafePath) { entry.contentStatus = 'missing'; member.issues.push('SKILL 内容缺失或相对路径无效：' + skill.id); }
      else if (extraTools.length) { member.issues.push('SKILL 工具超出员工允许范围：' + extraTools.join(', ')); }
      else if (context.scene === 'applyFailure') { member.issues.push('成员配置未成功应用'); }
      else if (context.scene === 'loadFailure' || context.scene === 'partial' && index > 0) { entry.contentStatus = 'failed'; member.issues.push('SKILL 内容装载失败：' + skill.id); }
      else if (!member.issues.length) { entry.contentStatus = 'loaded'; entry.content = full.content; entry.files = clone(files); }
      member.skills.push(entry);
    });
    dependencies.missing.filter(resource => resource.type === 'skill').forEach(skill => member.skills.push({ id: skill.id, version: skill.version,
      summaryStatus: 'blocked', contentStatus: 'missing', content: null, resourceBase: null, files: [] }));
    if (!hostCompatible) member.issues.push('dsh 组件版本不受当前原型支持');
    if (context.scene === 'applyFailure' && !member.issues.includes('成员配置未成功应用')) member.issues.push('成员配置未成功应用');
    member.issues = unique(member.issues);
    member.compatibilityStatus = !hostCompatible || member.skills.some(skill => skill.contentStatus === 'incompatible') ? 'incompatible' : 'compatible';
    if (!member.issues.length) { member.configStatus = 'applied'; member.status = 'active'; member.hostCreated = true; member.hostMemberId = member.plannedHostMemberId; member.hostSessionId = member.plannedHostSessionId; }
    member.stages = { read: member.readStatus, compatibility: member.compatibilityStatus, summary: member.skills.every(skill => skill.summaryStatus === 'discovered') ? 'discovered' : 'blocked', application: member.configStatus,
      content: member.skills.every(skill => skill.contentStatus === 'loaded') ? 'loaded' : 'incomplete', member: member.hostCreated ? 'created' : 'not-created' };
    return { member, resources };
  }
  function resolveDefinitions(state, team, config, version, context) {
    const globalIssues = checkPlan(config);
    let dsh = null;
    try {
      dsh = dshConfiguration(state, context);
      const capabilities = words(dsh.config.enabledCapabilities).map(item => item.toLowerCase());
      if (!capabilities.some(item => ['agentteam', 'agentteams', 'team', 'teams'].includes(item))) globalIssues.push('dsh 尚未启用 AgentTeam 能力');
      if (!supportedDsh.includes(dsh.config.componentVersion)) globalIssues.push('dsh 组件版本不受当前原型支持');
    } catch (error) { globalIssues.push(error.message); }
    const members = [], resources = dsh ? [dsh] : [];
    list(config.members).forEach((definition, index) => {
      const resolved = makeMember(state, definition, dsh, globalIssues, context, index, (team.id || 'employee') + '@' + version);
      members.push(resolved.member); resources.push(...resolved.resources);
    });
    const active = members.filter(member => member.status === 'active').length;
    const status = active === members.length && active > 0 ? 'active' : active > 0 ? 'partial' : 'failed';
    const seen = new Set();
    const snapshot = { source: 'AI 中心', team: team.type === 'employee' ? null : { id: team.id, name: team.name, version, config: clone(config) },
      dsh: clone(dsh), resources: resources.filter(resource => { const key = resource.id + '@' + resource.version; if (seen.has(key)) return false; seen.add(key); return true; }).map(clone) };
    return { ok: status === 'active', status, source: 'AI 中心', readStatus: 'read', members, issues: unique([...globalIssues, ...members.flatMap(member => member.issues)]), snapshot };
  }
  function resolveTeam(state, teamId, context) {
    context = context || {};
    try {
      sourceCheck(context);
      requireValue(!list(context.deniedTeamIds).includes(teamId), '团队无读取授权');
      const team = list(state.teams).find(item => item.id === teamId);
      requireValue(team, '团队缺失：' + teamId);
      requireValue(team.status === 'active', '团队未启用或未发布');
      const version = context.teamVersion || team.version;
      const config = versionConfig(team, version);
      requireValue(config, '团队可引用版本缺失：' + teamId + '@' + version);
      return resolveDefinitions(state, team, config, version, context);
    } catch (error) { return { ok: false, status: 'failed', source: 'AI 中心', readStatus: 'failed', members: [], issues: [error.message], snapshot: null }; }
  }
  function resolveEmployee(state, employeeId, version, context) {
    sourceCheck(context);
    resourceAccess(employeeId, context);
    const record = list(state.resources).find(item => item.id === employeeId && item.type === 'employee');
    requireValue(record, '数字员工缺失：' + employeeId);
    const chosenVersion = version || record.version;
    const config = { goal: '数字员工委托', leadId: employeeId, members: [{ employeeId, version: chosenVersion, role: '执行' }], taskPlan: [] };
    return resolveDefinitions(state, { id: employeeId, name: record.name, type: 'employee' }, config, chosenVersion, context);
  }
  function loadReceipt(state, teamId, resolved, context, employeeId) {
    const id = nextId(state, 'load');
    const receipt = { id, teamId: teamId || null, teamVersion: resolved.snapshot && resolved.snapshot.team && resolved.snapshot.team.version || null,
      employeeId: employeeId || null, source: 'AI 中心', sourceKind: 'local-prototype-config', status: resolved.status, readStatus: resolved.readStatus,
      simulated: true, createdAt: now(context), members: clone(resolved.members), issues: clone(resolved.issues), snapshot: clone(resolved.snapshot) };
    receipt.members.forEach(member => {
      member.plannedHostMemberId = 'dsh-member:' + id + ':' + member.employeeId; member.plannedHostSessionId = 'dsh-session:' + id + ':' + member.employeeId;
      member.hostMemberId = member.hostCreated ? member.plannedHostMemberId : null; member.hostSessionId = member.hostCreated ? member.plannedHostSessionId : null;
    });
    receipt.stages = { source: resolved.readStatus, read: resolved.readStatus, compatibility: receipt.members.every(member => member.compatibilityStatus === 'compatible') ? 'compatible' : 'failed',
      application: receipt.members.length && receipt.members.every(member => member.configStatus === 'applied') ? 'applied' : 'not-applied',
      summary: receipt.members.length && receipt.members.every(member => member.skills.every(skill => skill.summaryStatus === 'discovered')) ? 'discovered' : 'blocked',
      content: receipt.members.length && receipt.members.every(member => member.skills.every(skill => skill.contentStatus === 'loaded')) ? 'loaded' : 'incomplete' };
    state.loads.push(receipt);
    return receipt;
  }
  function snapshotAccess(state, task, context) {
    sourceCheck(context);
    for (const resource of list(task.snapshot && task.snapshot.resources)) resolveResource(state, { id: resource.id, version: resource.version }, context);
    for (const member of list(task.members)) {
      requireValue(!list(context.deniedIdentityRefs).includes(member.identityRef) && context.identityValid !== false, '执行身份已失效');
      for (const scope of task.objectScope) requireValue(contextScopes(context) === null || scopeAllows(contextScopes(context), scope), '调用对象范围已撤销：' + scope);
      for (const knowledge of member.knowledge) for (const document of list(knowledge.config.documents)) {
        const issues = liveDocumentIssues(state, knowledge.id, document, member.objectScope, context);
        requireValue(!issues.length, issues.join('；'));
      }
      for (const tool of member.tools) {
        requireValue(!list(context.deniedTools).includes(tool.id) && (!Array.isArray(context.allowedTools) || context.allowedTools.includes(tool.id)), '工具调用授权已撤销：' + tool.id);
        const service = state.resources.find(resource => resource.id === tool.serviceId);
        const current = service && service.published && list(service.published.tools).find(item => item.id === tool.id);
        requireValue(current && (!current.status || current.status === 'active'), '当前工具已停用或移除：' + tool.id);
        requireValue(current.version === tool.version, '提供方工具契约版本已变化：' + tool.id);
        for (const scope of words(current.scope)) requireValue(scopeAllows(member.objectScope, scope) && (contextScopes(context) === null || scopeAllows(contextScopes(context), scope)), '当前工具作用范围无授权：' + tool.id);
      }
    }
    const hostId = task.snapshot && task.snapshot.dsh && task.snapshot.dsh.id;
    const host = state.resources.find(resource => resource.id === hostId);
    const capabilities = words(host && host.published && host.published.enabledCapabilities).map(capability => capability.toLowerCase());
    requireValue(host && host.published && supportedDsh.includes(host.published.componentVersion), '当前宿主组件版本不受支持');
    requireValue(capabilities.some(capability => ['agentteam', 'agentteams', 'team', 'teams'].includes(capability)), '当前宿主已撤销 AgentTeam 启用能力');
    if (task.members.some(member => member.skills.length)) requireValue(capabilities.some(capability => ['skill', 'skills'].includes(capability)), '当前宿主已撤销 SKILL 装载能力');
    for (const member of task.members) {
      if (host.published.objectScope !== undefined) for (const scope of task.objectScope) requireValue(scopeAllows(host.published.objectScope, scope), '当前宿主对象范围已撤销');
      if (Array.isArray(host.published.allowedTools)) for (const tool of member.tools) requireValue(host.published.allowedTools.includes(tool.id), '当前宿主工具范围已撤销：' + tool.id);
    }
    requireValue(!['loadFailure', 'applyFailure', 'incompatible'].includes(context.scene), '宿主配置或装载检查未通过，任务未启动');
  }
  function citationsFor(task, employeeId) {
    const members = list(task.members).filter(member => !employeeId || member.employeeId === employeeId);
    return members.flatMap(member => member.knowledge.flatMap(knowledge => list(knowledge.config.documents).filter(document => document.content && document.source).map(document => ({
      knowledgeId: knowledge.id, knowledgeVersion: knowledge.version, documentId: document.id, documentVersion: document.version,
      indexVersion: document.indexVersion, source: clone(document.source), sourceVersion: document.sourceVersion, title: document.title
    }))));
  }
  function taskTimeline(task, event, content, payload, context) {
    task.timeline.push({ id: task.id + ':event-' + (task.timeline.length + 1), event, content: content || '', employeeId: payload.employeeId || null, stepId: payload.stepId || null, at: now(context), simulated: true });
    task.updatedAt = now(context);
  }
  function createTask(state, payload, context, previous) {
    sourceCheck(context);
    requireValue(text(payload.question) && text(payload.goal), '问题与任务目标不能为空');
    const objectScope = words(payload.objectScope), outputRequirements = words(payload.outputRequirements), constraints = words(payload.constraints);
    requireValue(objectScope.length, '对象范围不能为空');
    requireValue(outputRequirements.length, '输出要求不能为空');
    requireValue(Boolean(payload.teamId) !== Boolean(payload.employeeId), '请选择一个数字员工或团队');
    const resolved = payload.teamId ? resolveTeam(state, payload.teamId, { ...context, ...(payload.teamVersion ? { teamVersion: payload.teamVersion } : {}) })
      : resolveEmployee(state, payload.employeeId, payload.employeeVersion, context);
    requireValue(resolved.ok, '任务委托核对未通过：' + resolved.issues.join('；'));
    for (const member of resolved.members) for (const scope of objectScope) {
      requireValue(scopeAllows(member.objectScope, scope), '任务对象范围超出员工允许范围：' + member.employeeId + ' / ' + scope);
      requireValue(contextScopes(context) === null || scopeAllows(contextScopes(context), scope), '任务对象范围无授权：' + scope);
    }
    const receipt = loadReceipt(state, payload.teamId, resolved, context, payload.employeeId);
    const id = nextId(state, 'task');
    const plan = resolved.snapshot.team ? list(resolved.snapshot.team.config.taskPlan) : [];
    const task = { id, name: text(payload.question).slice(0, 48), question: text(payload.question), goal: text(payload.goal), objectScope,
      outputRequirements, constraints, teamId: payload.teamId || null, teamVersion: receipt.teamVersion, employeeId: payload.employeeId || null,
      employeeVersion: payload.employeeId ? resolved.members[0].employeeVersion : null, loadId: receipt.id, status: 'pending', attempt: previous ? previous.attempt + 1 : 1,
      previousAttemptId: previous ? previous.id : null, originalTaskId: previous ? previous.originalTaskId || previous.id : id,
      businessRef: typeof payload.businessRef === 'string' ? { reference: payload.businessRef } : clone(payload.businessRef || null), businessStatus: previous ? previous.businessStatus : 'unknown',
      sourceResourceId: payload.sourceResourceId || previous && previous.sourceResourceId || null,
      snapshot: clone(resolved.snapshot), members: clone(receipt.members), steps: plan.map(step => ({ id: step.id, subject: step.subject,
        employeeId: step.employeeId || null, assignedTo: step.employeeId || null, claimedBy: null, blockedBy: clone(list(step.blockedBy)), status: list(step.blockedBy).length ? 'blocked' : 'pending', output: null })),
      timeline: [], messages: [], supplements: [], outputs: [], review: null, completionStatus: null, simulated: true, createdAt: now(context), updatedAt: now(context) };
    taskTimeline(task, previous ? 'retry' : 'create', previous ? '基于当前明确配置创建新尝试，原尝试保留' : '委托已保存，采用版本已固定；等待开始', payload, context);
    state.tasks.push(task);
    return task;
  }
  function taskEvent(state, payload, context) {
    const task = state.tasks.find(item => item.id === payload.id);
    requireValue(task, '智能任务不存在');
    const event = payload.event;
    requireValue(['start', 'claim', 'assign', 'message', 'step-complete', 'wait', 'supplement', 'interrupt', 'resume', 'fail', 'complete', 'review', 'cancel', 'retry'].includes(event), '任务事件无效');
    if (event === 'retry') {
      requireValue(['failed', 'cancelled', 'completed', 'pending-review'].includes(task.status), '当前任务状态不能创建重试');
      const retried = createTask(state, { teamId: task.teamId, employeeId: task.employeeId, question: task.question, goal: task.goal,
        objectScope: clone(task.objectScope), outputRequirements: clone(task.outputRequirements), constraints: clone(task.constraints), businessRef: clone(task.businessRef),
        sourceResourceId: task.sourceResourceId, ...(payload.teamVersion ? { teamVersion: payload.teamVersion } : {}), ...(payload.employeeVersion ? { employeeVersion: payload.employeeVersion } : {}) }, context, task);
      return { id: retried.id, details: retried, message: '新尝试已保存，原输入与原失败依据保留' };
    }
    requireValue(!['completed', 'cancelled', 'failed'].includes(task.status), '已结束的智能任务不能执行此事件；可创建新尝试');
    let content = text(payload.content);
    const step = task.steps.find(item => item.id === payload.stepId);
    const member = task.members.find(item => item.employeeId === payload.employeeId);
    const runningOnly = () => requireValue(task.status === 'running', '请先开始或恢复智能任务');
    const dependencyCheck = () => requireValue(step.blockedBy.every(id => task.steps.some(prerequisite => prerequisite.id === id && prerequisite.status === 'completed')), '前置子任务尚未完成');
    const selectedMember = () => requireValue(member && member.status === 'active', '所选成员不在团队或未成功装载');
    if (['start', 'resume', 'claim', 'assign', 'step-complete', 'complete'].includes(event)) snapshotAccess(state, task, context);
    switch (event) {
      case 'start':
        requireValue(task.status === 'pending', '只能开始待开始的任务');
        if (context.scene === 'modelTimeout') {
          task.status = 'failed'; task.failure = { kind: 'model-timeout', content: '固定示例模型调用超时', simulated: true };
          task.members.forEach(item => { item.status = 'failed'; item.runStatus = 'failed'; item.issues.push('固定示例模型调用超时'); });
          content = '固定示例模型调用超时，任务失败';
        } else { task.status = 'running'; task.members.forEach(item => { item.runStatus = 'running'; }); content = content || '智能任务已开始（固定示例）'; }
        break;
      case 'assign':
        requireValue(['pending', 'running', 'waiting', 'blocked'].includes(task.status), '当前状态不能指派子任务');
        requireValue(step, '子任务不存在'); selectedMember();
        requireValue(!step.claimedBy && step.status !== 'completed', '已领取或完成的子任务不能重新指派');
        step.assignedTo = member.employeeId;
        content = content || '子任务已指派给 ' + member.name;
        break;
      case 'claim':
        runningOnly(); requireValue(step, '子任务不存在'); selectedMember(); dependencyCheck();
        requireValue(step.status !== 'completed' && !step.claimedBy, '子任务已完成或已被领取');
        requireValue(!step.assignedTo || step.assignedTo === member.employeeId, '子任务已指派给另一成员');
        step.assignedTo = member.employeeId; step.claimedBy = member.employeeId; step.status = 'running';
        content = content || '成员已领取子任务';
        break;
      case 'step-complete': {
        runningOnly(); requireValue(step, '子任务不存在'); dependencyCheck();
        requireValue(step.status === 'running' && step.claimedBy, '请先领取子任务');
        requireValue(!payload.employeeId || payload.employeeId === step.claimedBy, '只能由领取成员完成子任务');
        requireValue(content, '子任务产出不能为空');
        const output = { id: task.id + ':output-' + (task.outputs.length + 1), stepId: step.id, employeeId: step.claimedBy, content,
          sources: citationsFor(task, step.claimedBy), status: 'pending-review', simulated: true };
        step.status = 'completed'; step.output = clone(output); task.outputs.push(output);
        task.steps.filter(item => item.status === 'blocked' && item.blockedBy.every(id => task.steps.some(prerequisite => prerequisite.id === id && prerequisite.status === 'completed'))).forEach(item => { item.status = 'pending'; });
        break;
      }
      case 'message':
        requireValue(['pending', 'running', 'waiting', 'blocked', 'interrupted'].includes(task.status), '当前状态不能新增协作消息');
        requireValue(content, '协作消息不能为空');
        if (payload.employeeId) selectedMember();
        task.messages.push({ id: task.id + ':message-' + (task.messages.length + 1), employeeId: payload.employeeId || null, content, at: now(context), simulated: true });
        break;
      case 'wait':
        runningOnly(); task.status = 'waiting'; task.waitReason = content || '等待人工补充或成员进展'; content = task.waitReason;
        break;
      case 'supplement':
        requireValue(['pending', 'running', 'waiting', 'blocked', 'interrupted'].includes(task.status), '当前状态不能补充输入');
        requireValue(content, '补充输入不能为空');
        task.supplements.push({ content, at: now(context), simulated: true });
        break;
      case 'interrupt':
        requireValue(['running', 'waiting', 'blocked'].includes(task.status), '当前状态不能中断');
        task.status = 'interrupted'; task.members.forEach(item => { item.runStatus = 'interrupted'; }); content = content || '智能任务已中断';
        break;
      case 'resume':
        requireValue(['waiting', 'blocked', 'interrupted'].includes(task.status), '当前状态不能恢复');
        requireValue(task.members.every(item => item.status === 'active'), '失败成员必须通过新尝试重新装载');
        task.status = 'running'; task.members.forEach(item => { item.runStatus = 'running'; }); content = content || '沿用原输入与原资源版本恢复';
        break;
      case 'fail':
        requireValue(['pending', 'running', 'waiting', 'blocked', 'interrupted'].includes(task.status), '当前状态不能标记失败');
        task.status = 'failed'; task.failure = { kind: 'simulated-failure', content: content || '固定示例执行失败', employeeId: payload.employeeId || null, simulated: true };
        if (payload.employeeId) { selectedMember(); member.status = 'failed'; member.runStatus = 'failed'; member.issues.push(task.failure.content); }
        else task.members.forEach(item => { item.runStatus = 'failed'; });
        content = task.failure.content;
        break;
      case 'complete': {
        runningOnly();
        const partial = payload.partial === true || context.scene === 'partial';
        requireValue(partial || task.steps.every(item => item.status === 'completed'), '子任务尚未全部完成；只能保存明确的部分产出');
        content = content || task.outputs.map(output => output.content).join('\n') || '固定示例智能产出';
        task.outputs.push({ id: task.id + ':output-' + (task.outputs.length + 1), stepId: null, employeeId: null, content,
          sources: citationsFor(task), status: 'pending-review', simulated: true });
        task.status = 'pending-review'; task.completionStatus = partial ? 'partial' : 'full';
        task.members.forEach(item => { item.runStatus = partial ? 'partial' : 'pending-review'; });
        break;
      }
      case 'review':
        requireValue(task.status === 'pending-review', '仅待核对的产出可以人工核对');
        if (payload.outcome === 'changes-requested' || payload.approved === false) {
          task.review = { status: 'changes-requested', content: content || '需要补充核对', provenance: 'human', at: now(context) };
          task.status = 'waiting';
        } else {
          requireValue(task.completionStatus === 'full', '部分产出不能核对为完整智能任务');
          task.review = { status: 'approved', content: content || '示例人工核对通过', provenance: 'human', at: now(context) };
          task.status = 'completed'; task.outputs.forEach(output => { output.status = 'reviewed'; });
          task.members.forEach(item => { item.runStatus = 'completed'; });
        }
        content = task.review.content;
        break;
      case 'cancel':
        task.status = 'cancelled';
        task.cancellation = { intelligentStatus: 'cancelled', hostStatus: context.scene === 'cancelUnknown' ? 'unknown' : 'simulated-confirmed', businessRollback: 'not-requested', at: now(context) };
        task.members.forEach(item => { item.runStatus = 'cancelled'; });
        content = content || '智能任务已取消；业务委托与既有业务结果保留';
        break;
    }
    taskTimeline(task, event, content, payload, context);
    return { id: task.id, details: task, message: '智能任务事件已保存' };
  }
  function stable(value) {
    if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
    if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}';
    return JSON.stringify(value);
  }
  function validateEvaluationSet(config) {
    requireValue(Array.isArray(config.samples) && config.samples.length > 0, '评测集至少需要一个样本');
    requireValue(Array.isArray(config.rules) && config.rules.length > 0, '评分规则不能为空');
    requireValue(unique(config.samples.map(sample => sample.id)).length === config.samples.length, '评测样本标识重复');
    requireValue(unique(config.rules.map(rule => rule.id)).length === config.rules.length, '评分规则标识重复');
    for (const sample of config.samples) {
      requireValue(text(sample.id) && sample.input !== undefined && sample.input !== null && (typeof sample.input !== 'string' || text(sample.input)), '样本标识或输入缺失');
      requireValue(typeof sample.source === 'string' ? text(sample.source) : sample.source && typeof sample.source === 'object', '样本来源缺失');
    }
    for (const rule of config.rules) {
      requireValue(text(rule.id) && ['contains', 'equals', 'citation', 'human'].includes(rule.kind), '评分规则类型无效');
      requireValue(rule.weight === undefined || typeof rule.weight === 'number' && Number.isFinite(rule.weight) && rule.weight > 0, '规则权重必须为正数');
    }
  }
  function evaluationTarget(state, payload, context) {
    sourceCheck(context);
    const kind = payload.targetKind === 'agent' ? 'employee' : payload.targetKind;
    requireValue(['knowledge', 'model', 'skill', 'employee', 'team'].includes(kind), '评测目标类型不支持');
    if (kind === 'team' || kind === 'employee') {
      const resolved = kind === 'team' ? resolveTeam(state, payload.targetId, { ...context, ...(payload.targetVersion ? { teamVersion: payload.targetVersion } : {}) })
        : resolveEmployee(state, payload.targetId, payload.targetVersion, context);
      requireValue(resolved.ok, '评测目标依赖或装载未通过：' + resolved.issues.join('；'));
      return { kind, version: kind === 'team' ? resolved.snapshot.team.version : resolved.members[0].employeeVersion, snapshot: clone(resolved.snapshot), members: clone(resolved.members) };
    }
    resourceAccess(payload.targetId, context);
    const record = state.resources.find(item => item.id === payload.targetId);
    requireValue(record && record.type === kind, '评测目标缺失或类型不匹配');
    const version = payload.targetVersion || record.version;
    const dependencies = collectResources(state, [{ id: record.id, version }], context);
    requireValue(!dependencies.issues.length, '评测依赖核对未通过：' + dependencies.issues.join('；'));
    let dsh = null;
    if (kind === 'skill') {
      dsh = dshConfiguration(state, context);
      const skill = dependencies.resources.find(resource => resource.id === record.id);
      requireValue(supportedDsh.includes(dsh.config.componentVersion) && list(skill.config.compatible).includes(dsh.config.componentVersion) && context.scene !== 'incompatible', 'SKILL 评测装载不兼容');
      requireValue(words(dsh.config.enabledCapabilities).some(capability => ['skill', 'skills'].includes(capability.toLowerCase())), 'dsh 未启用 SKILL 装载');
      requireValue(list(skill.config.files).some(file => file.path === 'SKILL.md' && text(file.content)), 'SKILL 评测缺少完整内容');
      requireValue(!['loadFailure', 'applyFailure'].includes(context.scene), 'SKILL 评测内容未成功装载');
      for (const id of words(skill.config.allowedTools)) {
        let adoptedTool, serviceId;
        for (const service of dependencies.resources.filter(resource => resource.type === 'mcp')) {
          const tool = list(service.config.tools).find(item => item.id === id);
          if (tool) { adoptedTool = tool; serviceId = service.id; break; }
        }
        const currentService = state.resources.find(resource => resource.id === serviceId);
        const currentTool = currentService && currentService.published && list(currentService.published.tools).find(tool => tool.id === id);
        requireValue(adoptedTool && currentTool && (!currentTool.status || currentTool.status === 'active') && adoptedTool.version === currentTool.version, 'SKILL 评测工具契约不可用或版本变化：' + id);
        requireValue(!list(context.deniedTools).includes(id) && (!Array.isArray(context.allowedTools) || context.allowedTools.includes(id)), 'SKILL 评测工具未授权：' + id);
      }
      dependencies.resources.push(dsh);
    }
    for (const resource of dependencies.resources.filter(item => item.type === 'knowledge')) {
      for (const document of list(resource.config.documents)) {
        const currentIssues = liveDocumentIssues(state, resource.id, document, null, context);
        requireValue(!currentIssues.length, currentIssues.join('；'));
        requireValue(document.content && document.source && !['disabled', 'expired'].includes(document.status) && document.sourceStatus !== 'unavailable', '评测知识原文或来源不可用：' + document.id);
        requireValue(contextScopes(context) === null || words(document.scope).every(scope => scopeAllows(contextScopes(context), scope)), '评测知识范围无授权：' + document.id);
      }
    }
    return { kind, version, snapshot: { source: 'AI 中心', team: null, dsh: clone(dsh), resources: clone(dependencies.resources) }, members: [] };
  }
  function evaluateSamples(set, target, context) {
    const knowledge = target.snapshot.resources.filter(resource => resource.type === 'knowledge');
    const citationTask = { members: [{ knowledge }] };
    const citations = citationsFor(citationTask);
    const stringify = value => typeof value === 'string' ? value : JSON.stringify(value);
    return set.samples.map((sample, index) => {
      const hasReference = sample.reference !== undefined && sample.reference !== null && sample.reference !== '' || sample.expected !== undefined && sample.expected !== null && sample.expected !== '';
      const reference = sample.reference !== undefined ? sample.reference : sample.expected;
      const executionFailed = context.scene === 'modelTimeout' || context.scene === 'partial' && index > 0 || sample.sourceStatus === 'unavailable';
      const output = executionFailed ? null : sample.simulatedOutput !== undefined ? stringify(sample.simulatedOutput) : hasReference ? stringify(reference) : '固定示例分析：' + stringify(sample.input);
      const checks = set.rules.map(rule => {
        const wanted = rule.value === undefined || typeof rule.value === 'string' && !rule.value.trim() ? reference : rule.value;
        let passed = false, status = 'pending';
        if (!executionFailed && rule.kind !== 'human') {
          if (rule.kind === 'citation') { passed = citations.length > 0; status = passed ? 'passed' : 'failed'; }
          else if (wanted !== undefined && wanted !== null && wanted !== '') {
            passed = rule.kind === 'equals' ? output === stringify(wanted) : output.includes(stringify(wanted));
            status = passed ? 'passed' : 'failed';
          }
        }
        return { ruleId: rule.id, kind: rule.kind, weight: rule.weight || 1, status: executionFailed ? 'execution-failed' : status, score: status === 'pending' || executionFailed ? null : passed ? 100 : 0, provenance: rule.kind === 'human' ? 'human' : 'actual-rule' };
      });
      const scored = checks.filter(check => check.score !== null);
      const ruleScore = scored.length ? Math.round(scored.reduce((sum, check) => sum + check.score * check.weight, 0) / scored.reduce((sum, check) => sum + check.weight, 0)) : null;
      const status = executionFailed ? 'execution-failed' : !hasReference || checks.some(check => check.status === 'pending') ? 'pending-human' : checks.some(check => check.status === 'failed') ? 'failed' : 'passed';
      return { id: sample.id, title: sample.title || sample.id, input: clone(sample.input), source: clone(sample.source), reference: clone(reference === undefined ? null : reference),
        output, status, citations: executionFailed ? [] : clone(citations), issues: executionFailed ? [context.scene === 'modelTimeout' ? '固定示例模型调用超时' : '样本来源或执行不可用'] : !hasReference ? ['没有参考结果，须人工核对，不计为通过'] : [],
        scores: { rule: { provenance: 'actual-rule', label: '固定示例输出的本地规则判定', score: ruleScore, checks },
          model: { provenance: 'simulated-model', label: '固定模型模拟评分，非实际模型测量', score: executionFailed ? null : 86 - index % 3 * 4 },
          human: { provenance: 'human', status: 'pending', score: null, label: '待人工核对' } },
        dimensions: { citation: { status: executionFailed ? 'not-run' : citations.length ? 'present' : 'missing', provenance: 'actual-rule' },
          correctness: { status: hasReference ? status : 'pending-human', provenance: 'actual-rule' }, semantic: { status: 'pending-human', provenance: 'human' },
          requirements: { status: executionFailed ? 'not-run' : output ? 'example-output-present' : 'missing', provenance: 'actual-rule' },
          tools: { status: executionFailed ? 'not-run' : 'simulated', provenance: 'simulated' }, collaboration: { status: target.kind === 'team' ? 'simulated' : 'not-applicable', provenance: 'simulated' } },
        usage: { tokens: executionFailed ? 0 : 120 + index * 18, durationMs: executionFailed ? 30000 : 420 + index * 70, provenance: 'simulated' }, simulated: true };
    });
  }
  function evaluationRun(state, payload, context) {
    sourceCheck(context);
    const set = state.evaluationSets.find(item => item.id === payload.setId);
    requireValue(set, '评测集不存在');
    validateEvaluationSet(set);
    const target = evaluationTarget(state, payload, context);
    const samples = evaluateSamples(set, target, context);
    const mean = values => values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
    const summary = { total: samples.length, passed: samples.filter(sample => sample.status === 'passed').length, failed: samples.filter(sample => sample.status === 'failed').length,
      pending: samples.filter(sample => sample.status === 'pending-human').length, executionFailed: samples.filter(sample => sample.status === 'execution-failed').length,
      ruleScore: mean(samples.filter(sample => sample.reference !== null && sample.scores.rule.score !== null).map(sample => sample.scores.rule.score)),
      modelScore: mean(samples.filter(sample => sample.scores.model.score !== null).map(sample => sample.scores.model.score)), humanPending: samples.length };
    const report = { id: nextId(state, 'evaluation'), setId: set.id, setVersion: set.version, targetId: payload.targetId, targetKind: target.kind, targetVersion: target.version,
      status: summary.executionFailed === samples.length ? 'failed' : summary.pending || summary.failed || summary.executionFailed ? 'pending-review' : 'completed',
      simulated: true, createdAt: now(context), snapshot: clone(target.snapshot), setSnapshot: clone({ id: set.id, name: set.name, version: set.version, samples: set.samples, rules: set.rules }),
      samples, summary, comparison: null, scoreProvenance: { rule: 'actual-rule', model: 'simulated-model', human: 'human' } };
    if (payload.baselineId) {
      const baseline = state.evaluations.find(item => item.id === payload.baselineId);
      requireValue(baseline, '比较基线评测不存在');
      const sameConditions = baseline.setId === report.setId && baseline.setVersion === report.setVersion && baseline.targetKind === report.targetKind
        && stable(baseline.setSnapshot.samples) === stable(report.setSnapshot.samples) && stable(baseline.setSnapshot.rules) === stable(report.setSnapshot.rules);
      report.comparison = { baselineId: baseline.id, comparable: sameConditions, reason: sameConditions ? '同一评测集版本、输入与评分规则，可以比较固定示例结果' : '评测集版本、输入、评分规则或目标类型不同，只可并列查看',
        conditions: { setId: set.id, setVersion: set.version, sameInput: stable(baseline.setSnapshot.samples) === stable(report.setSnapshot.samples), sameRules: stable(baseline.setSnapshot.rules) === stable(report.setSnapshot.rules) } };
      if (sameConditions) {
        if (report.summary.ruleScore !== null && baseline.summary.ruleScore !== null) report.comparison.ruleScoreDelta = report.summary.ruleScore - baseline.summary.ruleScore;
        if (report.summary.modelScore !== null && baseline.summary.modelScore !== null) report.comparison.modelScoreDelta = report.summary.modelScore - baseline.summary.modelScore;
      }
      report.comparison.resourceChanges = unique([...list(baseline.snapshot.resources).map(resource => resource.id), ...report.snapshot.resources.map(resource => resource.id)]).filter(id => {
        const before = baseline.snapshot.resources.filter(resource => resource.id === id), after = report.snapshot.resources.filter(resource => resource.id === id);
        return stable(before) !== stable(after);
      });
    }
    state.evaluations.push(report);
    return { id: report.id, details: report, message: '固定示例评测报告已保存，评分出处分别记录' };
  }
  const handlers = {
    'team-save': function (state, payload) {
      requireValue(text(payload.name), '团队名称不能为空');
      requireValue(payload.config && typeof payload.config === 'object' && !Array.isArray(payload.config), '团队配置格式无效');
      let team = state.teams.find(item => item.id === payload.id);
      requireValue(!state.teams.some(item => item.name === text(payload.name) && (!team || item.id !== team.id)), '团队名称重复');
      if (!team) { team = { id: text(payload.id) || nextId(state, 'team'), name: text(payload.name), status: 'draft', version: 0, draft: {}, published: null, history: [] }; state.teams.push(team); }
      team.name = text(payload.name); team.draft = clone(payload.config);
      return { id: team.id, details: team, message: '团队草稿已保存' };
    },
    'team-publish': function (state, payload, context) {
      sourceCheck(context);
      const team = state.teams.find(item => item.id === payload.id);
      requireValue(team, '团队不存在');
      const resolved = resolveDefinitions(state, team, team.draft, team.version + 1, context);
      requireValue(resolved.ok, '团队发布核对未通过：' + resolved.issues.join('；'));
      if (team.published && !list(team.history).some(item => item.version === team.version)) team.history.push({ version: team.version, config: clone(team.published) });
      team.version++; team.published = clone(team.draft); team.status = 'active';
      team.history.push({ version: team.version, config: clone(team.published) });
      return { id: team.id, details: team, message: '团队已形成可引用示例版本' };
    },
    'team-status': function (state, payload) {
      const team = state.teams.find(item => item.id === payload.id);
      requireValue(team, '团队不存在');
      requireValue(['active', 'disabled', 'inactive'].includes(payload.status), '团队状态无效');
      requireValue(payload.status !== 'active' || team.published, '草稿团队须先发布');
      team.status = payload.status === 'inactive' ? 'disabled' : payload.status;
      return { id: team.id, details: team, message: '团队状态已保存' };
    },
    'team-delete': function (state, payload) {
      requireValue(state.teams.some(item => item.id === payload.id), '团队不存在');
      const consumers = [...state.loads, ...state.tasks, ...state.evaluations].filter(item => item.teamId === payload.id || item.targetKind === 'team' && item.targetId === payload.id || item.snapshot && item.snapshot.team && item.snapshot.team.id === payload.id);
      requireValue(!consumers.length, '团队仍被运行、任务或评测引用，不能删除：' + consumers.map(item => item.id).join(', '));
      state.teams = state.teams.filter(item => item.id !== payload.id);
      return { id: payload.id, message: '未被引用的团队已删除' };
    },
    'runtime-load': function (state, payload, context) {
      requireValue(text(payload.teamId), '请选择团队');
      const resolved = resolveTeam(state, payload.teamId, { ...context, ...(payload.teamVersion ? { teamVersion: payload.teamVersion } : {}) });
      const receipt = loadReceipt(state, payload.teamId, resolved, context);
      return { id: receipt.id, details: receipt, message: resolved.ok ? '示例配置读取与成员装载已记录' : '读取或装载异常已记录，失败成员未启动' };
    },
    'task-create': function (state, payload, context) {
      const task = createTask(state, payload, context);
      return { id: task.id, details: task, message: '智能委托已保存，明确资源版本已固定' };
    },
    'task-event': taskEvent,
    'evaluation-set-save': function (state, payload) {
      requireValue(text(payload.name), '评测集名称不能为空');
      const config = payload.config || payload;
      validateEvaluationSet(config);
      let set = state.evaluationSets.find(item => item.id === payload.id);
      requireValue(!state.evaluationSets.some(item => item.name === text(payload.name) && (!set || item.id !== set.id)), '评测集名称重复');
      if (!set) { set = { id: text(payload.id) || nextId(state, 'evaluation-set'), name: text(payload.name), version: 0, samples: [], rules: [], history: [] }; state.evaluationSets.push(set); }
      if (set.version) set.history.push({ version: set.version, config: clone({ samples: set.samples, rules: set.rules }) });
      set.name = text(payload.name); set.version++; set.samples = clone(config.samples); set.rules = clone(config.rules);
      return { id: set.id, details: set, message: '评测输入与规则已保存为明确版本' };
    },
    'evaluation-set-delete': function (state, payload) {
      requireValue(state.evaluationSets.some(item => item.id === payload.id), '评测集不存在');
      requireValue(!state.evaluations.some(item => item.setId === payload.id), '评测集仍被报告引用，不能删除');
      state.evaluationSets = state.evaluationSets.filter(item => item.id !== payload.id);
      return { id: payload.id, message: '未被引用的评测集已删除' };
    },
    'evaluation-run': evaluationRun
  };
  function dispatch(state, action, payload, context) {
    context = context || {}; payload = payload || {};
    if (context.role === 'viewer') return resultFailure(state, '只读身份不能管理或运行示例');
    if (context.scene === 'saveFailure') return resultFailure(state, '示例保存失败，输入与原状态保留');
    if (!handlers[action]) return resultFailure(state, '不支持的运行操作：' + action);
    try {
      requireValue(state && state.schemaVersion === 1 && Number.isInteger(state.revision), 'AI 状态版本无效');
      for (const key of ['resources', 'teams', 'records', 'loads', 'tasks', 'evaluationSets', 'evaluations']) requireValue(Array.isArray(state[key]), 'AI 状态集合缺失：' + key);
      const next = clone(state);
      const output = handlers[action](next, clone(payload), context);
      next.revision = state.revision + 1;
      return { ok: true, state: next, message: output.message || '操作已保存', ...(output.id ? { id: output.id } : {}), ...(output.details ? { details: output.details } : {}) };
    } catch (error) { return resultFailure(state, error.message || '运行输入无效'); }
  }
  return { dispatch, resolveTeam };
});
