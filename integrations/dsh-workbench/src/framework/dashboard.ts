import { readOntologyFrontendModel } from '../../../../frontend/packages/workbench/src/services/ontology-service.ts';
export type DashboardCount = number | null;
export type DashboardModels = Partial<Record<'ontology' | 'data' | 'application', () => unknown>>;
type Entry = Record<string, unknown>;

export const dashboardStorageKeys = {
  ontology: 'metaontoos-ontology-workbench-v2',
  data: 'metaontoos-data-workbench-v1',
  application: 'metaontoos-application-center-v1',
} as const;

function record(value: unknown): Entry | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Entry : null;
}

function entries(value: unknown): Entry[] | null {
  if (!Array.isArray(value) || !value.every(item => record(item) && typeof item.id === 'string' && item.id.length > 0)) return null;
  return new Set(value.map(item => item.id)).size === value.length ? value : null;
}

const count = (value: unknown): DashboardCount => entries(value)?.length ?? null;

/** Read only: a missing save uses the center's own seed, a broken save stays unavailable. */
export function readDashboard(storage: Pick<Storage, 'getItem'>, models: DashboardModels) {
  function read(kind: keyof DashboardModels, version: number): Entry | null {
    try {
      if (kind === 'ontology') { const formal = readOntologyFrontendModel(storage); if (formal) return formal as unknown as Entry; }
      const raw = storage.getItem(dashboardStorageKeys[kind]);
      const saved = raw === null ? models[kind]?.() : JSON.parse(raw);
      const state = record(kind === 'data' && raw !== null ? record(saved)?.state : saved);
      return state?.schemaVersion === version ? state : null;
    } catch { return null; }
  }
  const ontology = read('ontology', 2);
  const working = record(ontology?.working);
  const objects = entries(working?.objects);
  const propertyLists = objects?.map(object => entries(object.properties));
  const data = read('data', 1);
  const application = read('application', 1);
  const apps = entries(application?.apps);
  const pageLists = apps?.map(app => entries(record(app.draft)?.pages));
  const resourceCount = (value: unknown): DashboardCount => {
    const resources = entries(value);
    if (!resources || !apps || !resources.every(resource => typeof resource.appId === 'string')) return null;
    return resources.filter(resource => !resource.deleted && apps.some(app => app.id === resource.appId)).length;
  };
  return {
    ontology: {
      objects: objects?.length ?? null,
      relations: count(working?.relations),
      properties: propertyLists?.every(list => list !== null) ? propertyLists.reduce((total, list) => total + list!.length, 0) : null,
      semantics: count(record(ontology?.semantics)?.items),
      actions: count(working?.actions),
      flows: count(working?.flows),
    },
    data: { sources: count(data?.sources), assets: count(data?.assets) },
    application: {
      apps: apps?.length ?? null,
      flows: resourceCount(application?.flows),
      forms: resourceCount(application?.forms),
      dashboards: pageLists?.every(list => list !== null) ? pageLists.reduce((total, list) => total + list!.filter(page => page.type === 'dashboard').length, 0) : null,
    },
  };
}

export type DashboardSummary = ReturnType<typeof readDashboard>;

type PrototypeApi = { createDemo?: () => unknown };
type PrototypeName = 'SemanticState' | 'ApplicationState' | 'ApplicationFlowReference' | 'OntologyState' | 'DataState';
const scripts = new Map<string, Promise<void>>();

function loadScript(file: string, name: PrototypeName): Promise<void> {
  const apis = window as Window & Partial<Record<PrototypeName, PrototypeApi>>;
  if (apis[name]) return Promise.resolve();
  const existing = scripts.get(file);
  if (existing) return existing;
  const pending = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    let timeout: ReturnType<typeof setTimeout>;
    function finish(error?: Error) {
      clearTimeout(timeout);
      script.onload = script.onerror = null;
      if (error) { script.remove(); reject(error); } else resolve();
    }
    script.src = `/metaontoos/assets/${file}`;
    script.onload = () => finish(apis[name] ? undefined : new Error('Prototype model unavailable'));
    script.onerror = () => finish(new Error('Prototype model unavailable'));
    timeout = setTimeout(() => finish(new Error('Prototype model timed out')), 12000);
    document.head.appendChild(script);
  });
  scripts.set(file, pending);
  void pending.catch(() => { if (scripts.get(file) === pending) scripts.delete(file); });
  return pending;
}

/** Load the exact, hash-checked model files served to the center iframes. */
export async function loadDashboardModels(): Promise<DashboardModels> {
  const applicationReady = loadScript('application-state.js', 'ApplicationState');
  const results = await Promise.allSettled([
    (async () => {
      await Promise.all([loadScript('semantic-state.js', 'SemanticState'), applicationReady]);
      await loadScript('application-flow-reference.js', 'ApplicationFlowReference');
      await loadScript('ontology-state.js', 'OntologyState');
    })(),
    loadScript('data-state.js', 'DataState'),
    applicationReady,
  ]);
  const apis = window as Window & Partial<Record<PrototypeName, PrototypeApi>>;
  const models: DashboardModels = {};
  const sources = [['ontology', 'OntologyState'], ['data', 'DataState'], ['application', 'ApplicationState']] as const;
  sources.forEach(([kind, name], index) => {
    if (results[index].status === 'fulfilled' && typeof apis[name]?.createDemo === 'function') models[kind] = apis[name]!.createDemo;
  });
  return models;
}
