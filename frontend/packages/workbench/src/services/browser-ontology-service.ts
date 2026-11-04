import type { OntologyService, OntologySnapshot } from '../contracts/ontology.ts';
import { createOntologyService, ONTOLOGY_STORAGE_KEY } from './ontology-service.ts';

/** All cooperating browser pages serialize writes before the service revision check. */
export function createBrowserOntologyService(storage: Pick<Storage, 'getItem' | 'setItem'>, locks: LockManager | undefined): OntologyService {
  const service = createOntologyService(storage);
  const write = async (action: () => Promise<OntologySnapshot>, signal?: AbortSignal): Promise<OntologySnapshot> => {
    if (!locks) return Promise.reject(new Error('当前浏览器不支持并行保存保护，请使用新版浏览器编辑。'));
    return await locks.request(ONTOLOGY_STORAGE_KEY, { mode: 'exclusive', signal }, action);
  };
  return { load: signal => service.load(signal), save: (model, revision, signal) => write(() => service.save(model, revision, signal), signal), importPrototype: (revision, signal) => write(() => service.importPrototype(revision, signal), signal), publishToKernel: () => Promise.reject(new Error('当前为浏览器本地模型，未连接语义内核。')), mirrorStatus: () => service.mirrorStatus(), lineage: () => Promise.reject(new Error('当前为浏览器本地模型，未连接语义内核。')) };
}
