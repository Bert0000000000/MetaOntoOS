/**
 * DSH 0.3.0-rc.4 moved the model catalog from the session controller
 * (`session/modelCatalog`) to the settings controller (`models/catalog`, exposed
 * as `remote.models.catalog`). Keep the pinned 0.2.3-alpha.2 runtime working
 * while preferring the rc.4 contract when it is present.
 *
 * @param {unknown} remote The client `ctx.remote` service.
 * @param {(name: string) => unknown} [getService] Optional Cordis service
 * resolver (usually `name => ctx.get(name)`). On rc.4 `remote.models` is a
 * separate Cordis service: reading `ctx.remote.models` without declaring it in
 * the plugin's required `inject` list throws. Resolving it on demand keeps the
 * workbench compatible with older runtimes where that service does not exist.
 * @returns {Promise<unknown>} The official remote result, unchanged.
 */
export function requestPersonalModelCatalog(remote, getService) {
  const models = typeof getService === 'function' ? getService('remote.models') : remote?.models;
  if (typeof models?.catalog === 'function') return models.catalog();
  const session = remote?.session;
  if (typeof session?.modelCatalog === 'function') return session.modelCatalog();
  throw new Error('当前个人实例未提供模型目录接口。');
}
