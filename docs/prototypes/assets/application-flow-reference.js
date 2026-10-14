(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ApplicationFlowReference = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const storageKey = 'metaontoos-application-center-v1';
  const text = value => typeof value === 'string' ? value.trim() : '';
  const blocked = errors => ({ok: false, errors: Array.isArray(errors) ? errors : [errors]});
  const available = flow => flow && !flow.deleted && !['removed', 'disabled', 'missing'].includes(flow.status);
  const validCatalog = catalog => catalog && Array.isArray(catalog.apps) && Array.isArray(catalog.flows) && !catalog.loadError;
  const listFlows = (catalog, appId) => validCatalog(catalog) ? catalog.flows.filter(flow => flow.appId === appId && available(flow) && Array.isArray(flow.versions) && flow.versions.length) : [];
  const listVersions = (catalog, appId, flowId) => listFlows(catalog, appId).find(flow => flow.id === flowId)?.versions || [];
  function readCatalog(storage, model) {
    try {
      const raw = storage.getItem(storageKey), state = raw == null ? model.createDemo() : JSON.parse(raw);
      const upgraded = model.upgrade ? model.upgrade(state) : state;
      if (!validCatalog(upgraded)) throw new Error('catalog');
      return upgraded;
    } catch (_) { return {apps: [], flows: [], loadError: '应用流程目录暂不可用，请到应用中心核对后重试。'}; }
  }
  function inspect(catalog, reference) {
    const errors = [];
    if (!validCatalog(catalog)) return blocked(catalog?.loadError || '需要重新读取应用中心目录后核对应用流程引用。');
    const applicationId = text(reference.applicationId), flowId = text(reference.flowId), flowVersion = text(reference.flowVersion), objectId = text(reference.objectId);
    const app = catalog.apps.find(app => app.id === applicationId);
    const matches = catalog.flows.filter(flow => flow.id === flowId), flow = matches[0];
    if (!applicationId || !app || app.deleted) errors.push('所属应用不存在或已移除。');
    if (!flowId || matches.length !== 1 || !available(flow)) errors.push('所引用的应用流程不存在、已移除或不可用。');
    if (flow && flow.appId !== applicationId) errors.push('流程不属于所选应用，请重新选择该应用内的流程。');
    const versions = Array.isArray(flow?.versions) ? flow.versions.filter(version => version.version === flowVersion) : [];
    const version = versions[0];
    if (!flowVersion || versions.length !== 1 || !version?.snapshot) errors.push('所引用的流程版本未发布或已不存在。');
    const objectRefs = version?.snapshot?.objectRefs;
    if (!objectId || !Array.isArray(objectRefs) || !objectRefs.some(ref => ref.id === objectId && text(ref.version) && (!ref.status || ref.status === 'published'))) errors.push('流程发布版本未关联此共享本体对象，请选择允许的作用对象。');
    return errors.length ? blocked(errors) : {ok: true, errors: [], app, flow, version, objectRefs};
  }
  function createStep(catalog, reference) {
    const result = inspect(catalog, reference);
    if (!result.ok) return result;
    return {ok: true, errors: [], step: {id: text(reference.stepId) || `application-ref-${Date.now().toString(36)}`, name: result.version.snapshot.name || result.flow.name, kind: 'application-flow', applicationId: reference.applicationId, flowId: reference.flowId, flowVersion: reference.flowVersion, actionId: '', condition: '', nextIds: [], inputs: '共享本体对象引用', outputs: '应用流程业务结果引用'}};
  }
  function validateReferences(store, catalog) {
    const errors = [];
    for (const composition of store?.working?.flows || []) for (const step of composition.steps || []) {
      if (step.kind !== 'application-flow') continue;
      const result = inspect(catalog, {...step, objectId: composition.objectId});
      errors.push(...result.errors.map(error => `${composition.name || composition.id} / ${step.name || step.id}：${error}`));
    }
    return [...new Set(errors)];
  }
  function removeStepReference(store, compositionId, stepId, role = 'editor') {
    if (!['editor', 'no-publish'].includes(role)) return blocked('模拟只读身份没有解除引用权限。');
    const composition = store?.working?.flows.find(flow => flow.id === compositionId), step = composition?.steps.find(step => step.id === stepId);
    if (!step || step.kind !== 'application-flow') return blocked('未找到应用流程引用。');
    composition.steps = composition.steps.filter(step => step.id !== stepId);
    for (const remaining of composition.steps) remaining.nextIds = (remaining.nextIds || []).filter(id => id !== stepId);
    store.review = null;
    if (Array.isArray(store.logs)) store.logs.push({id: `log-${store.logs.length + 1}`, action: 'unlink-application-flow', collection: 'flows', resourceId: compositionId, detail: `解除 ${step.applicationId} / ${step.flowId} v${step.flowVersion} 的本体引用；应用源流程保留。`, at: new Date().toISOString(), simulated: true});
    return {ok: true, errors: []};
  }
  function applicationUrl(appId, flowId = '', embed = null) {
    const route = `#${encodeURIComponent(appId || 'operations')}/flows${flowId ? '/' + encodeURIComponent(flowId) : ''}`;
    if (embed?.enabled) { const url = embed.urlFor('application-center.html', 'APP', 'APP-05'); url.hash = route; return url.href; }
    return 'application-center.html' + route;
  }
  return {storageKey, readCatalog, listFlows, listVersions, inspect, createStep, validateReferences, removeStepReference, applicationUrl};
});
