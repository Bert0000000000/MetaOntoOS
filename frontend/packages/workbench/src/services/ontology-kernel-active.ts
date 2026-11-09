import type {OntologyKernelService} from '../contracts/ontology-kernel.ts';
import type {OntologyModel,OntologySnapshot} from '../contracts/ontology.ts';
import {workbenchModelFromDefinition} from './ontology-workbench-projection.ts';

/**
 * Read the kernel's active published workbench model.
 *
 * Phase 4 moved the data-center/application model reads off the frozen legacy snapshot, and Phase 5
 * Slice 4 retired the ordinary `GET /api/ontology/model` route entirely. The browser only needs the
 * same read-only surface the ontology workbench uses: the model directory (with active markers) and
 * the immutable current version record. Failures are explicit — there is no legacy fallback here.
 */
export interface ActiveKernelModel {
  modelId: string;
  version: string;
  revision: number;
  digest: string;
  model: OntologyModel;
  /** Snapshot shape existing screens already consume; `revision` is the kernel record revision. */
  snapshot: OntologySnapshot;
}

const modelError = (message: string, code: string) => Object.assign(Error(message), {code});

export async function loadActiveKernelModel(
  kernel: Pick<OntologyKernelService, 'models' | 'model'>,
  signal?: AbortSignal,
): Promise<ActiveKernelModel> {
  let directory;
  try { directory = await kernel.models({}, signal); }
  catch (reason) { throw modelError('无法读取本体内核模型目录，请稍后重试。', 'KERNEL_MODEL_UNAVAILABLE'); }
  // The directory may contain several per-`modelId` active pointers. When the backend emits the
  // explicit workspace marker, only that entry is the platform current model; a legacy response
  // without the field keeps the previous single-active fallback.
  const declaredWorkspace = directory.items.some(item => typeof item.workspaceActive === 'boolean');
  const active = declaredWorkspace
    ? directory.items.find(item => item.workspaceActive === true && item.active)
    : directory.items.find(item => item.active);
  if (!active) throw modelError('本体中心尚无已发布并激活的模型，请先在本体中心完成发布。', 'KERNEL_MODEL_ABSENT');
  let record;
  try { record = await kernel.model(active.modelId, active.version, undefined, signal); }
  catch (reason) { throw modelError('内核已发布模型的当前版本读取失败，请稍后重试。', 'KERNEL_MODEL_UNAVAILABLE'); }
  if (!record) throw modelError('内核已发布模型的当前版本不可用，请稍后重试。', 'KERNEL_MODEL_ABSENT');
  let model: OntologyModel;
  try { model = workbenchModelFromDefinition(record.definition); }
  catch { throw modelError('内核已发布模型定义无法还原，请联系管理员。', 'KERNEL_MODEL_INVALID'); }
  return {
    modelId: active.modelId, version: active.version, revision: record.revision, digest: record.digest, model,
    snapshot: {schemaVersion: 1, revision: record.revision, updatedAt: new Date().toISOString(), source: 'database', model},
  };
}

/** Explicit Chinese message for the UI, never a silent legacy read. */
export function activeKernelModelMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : '内核已发布模型读取失败，请稍后重试。';
}
