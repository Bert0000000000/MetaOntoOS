/**
 * Where a read is served from.
 *
 * There is no unified query language here yet, so this is deliberately not a general query planner:
 * it answers one question — for this kind of read, which store holds the answer — and every caller
 * that currently hard-codes "kernel if configured, else PostgreSQL" routes through it instead. That
 * keeps the decision in one place, which is the part of query routing that is real today.
 *
 * A kind is routed only to a store that can actually serve it. When the chosen store is unavailable
 * the caller must fail: falling through to a store that holds a stale or partial copy is how a
 * mirror silently becomes a second authority.
 */
export type ReadKind = 'model' | 'object' | 'relation' | 'adjacency' | 'fact';
export type ReadTarget = 'kernel' | 'projection' | 'postgres';

export interface StoreCapabilities {
  /** A semantic kernel is configured *and* is expected to hold the workspace model. */
  kernel: boolean;
  /** The derived projection has been built for this workspace. */
  projection: boolean;
}

export function routeRead(kind: ReadKind, capabilities: StoreCapabilities): {target: ReadTarget; reason: string} {
  switch (kind) {
    case 'model':
    case 'object':
    case 'relation':
      return capabilities.kernel
        ? {target: 'kernel', reason: '本体域权威在语义内核'}
        : {target: 'postgres', reason: '未配置语义内核，本体仍由 PostgreSQL 承载'};
    case 'adjacency':
      // Type adjacency is derived: the projection answers it when built, the kernel can always
      // recompute it from the model, and PostgreSQL never holds it.
      if (capabilities.projection) return {target: 'projection', reason: '类型邻接由派生投影提供'};
      return capabilities.kernel
        ? {target: 'kernel', reason: '派生投影尚未构建，回落到权威模型遍历'}
        : {target: 'postgres', reason: '既无投影也无内核，只能读本地模型'};
    case 'fact':
      return {target: 'postgres', reason: '原始事实与解析行只存在事实数据层'};
  }
}
