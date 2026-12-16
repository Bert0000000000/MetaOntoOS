import postgres from 'postgres';
import type {RuntimeConfig} from '../config.ts';
import type {PublishedConsumer, PublishConsumerProbe, ReadyMappingRun} from '../ontology-kernel/publish-consumer-guard.ts';
import {workspaceAssetsLockKey} from '../data/asset-lock.ts';

type LockQuery = (strings: TemplateStringsArray, ...values: unknown[]) => PromiseLike<readonly Record<string, unknown>[]>;
type LockConnection = LockQuery & {release(): void};
type LockClient = {reserve(): Promise<LockConnection>; end(options?: {timeout?: number}): Promise<void>};

const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, Math.max(1, ms)));
const timeoutError = () => new Error('PUBLISH_CONSUMER_LOCK_TIMEOUT');

/**
 * Dedicated PostgreSQL session for serialising model activation against active-snapshot consumers.
 *
 * Application writes and mapping check/apply transactions hold the shared form of
 * `application-assets-v1:<workspace>` for their whole transaction. A publish guard reserves a
 * separate PostgreSQL client (never the application pool), holds the exclusive form across
 * verification and the kernel commit, and only uses that reserved session for its own read
 * queries. This prevents a same-pool deadlock between the lock holder and a guarded transaction.
 */
export class PostgresPublishConsumerProbe implements PublishConsumerProbe {
  private readonly client: LockClient;
  private readonly ownsClient: boolean;
  private readonly timeoutMs: number;
  private readonly retryMs: number;
  private readonly operatorId: string;
  private active?: {workspaceId: string; connection: LockConnection};

  constructor(config: Pick<RuntimeConfig, 'databaseUrl' | 'operatorId'>, options: {timeoutMs?: number; retryMs?: number; maxConnections?: number; client?: LockClient} = {}) {
    if (!config.operatorId) throw new Error('PUBLISH_CONSUMER_OPERATOR_REQUIRED');
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.retryMs = options.retryMs ?? 50;
    this.operatorId = config.operatorId;
    this.ownsClient = options.client === undefined;
    this.client = options.client ?? (postgres(config.databaseUrl, {max: options.maxConnections ?? 1, onnotice: () => {}}) as unknown as LockClient);
  }

  async withExclusivePublicationLock<T>(workspaceId: string, run: () => Promise<T>): Promise<T> {
    if (!workspaceId) throw new Error('PUBLISH_CONSUMER_WORKSPACE_REQUIRED');
    const deadline = Date.now() + this.timeoutMs;
    const connection = await this.reserve(deadline);
    const key = workspaceAssetsLockKey(workspaceId);
    let locked = false;
    try {
      for (;;) {
        const [row] = await connection`select pg_try_advisory_lock(hashtextextended(${key},0)) as locked`;
        if (row?.locked === true) {
          locked = true;
          break;
        }
        if (Date.now() >= deadline) throw timeoutError();
        await delay(Math.min(this.retryMs, deadline - Date.now()));
      }
      if (this.active) throw new Error('PUBLISH_CONSUMER_PROBE_BUSY');
      this.active = {workspaceId, connection};
      try {
        return await run();
      } finally {
        this.active = undefined;
      }
    } finally {
      if (locked) {
        try {
          await connection`select pg_advisory_unlock(hashtextextended(${key},0))`;
        } catch {
          // The reserved session is about to be discarded, which releases its session locks.
        }
      }
      connection.release();
    }
  }

  async publishedApplications(workspaceId: string, modelId: string, limit: number): Promise<PublishedConsumer[]> {
    const active = this.active;
    if (!active || active.workspaceId !== workspaceId) throw new Error('PUBLISH_CONSUMER_PROBE_UNLOCKED');
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new Error('PUBLISH_CONSUMER_PROBE_LIMIT');
    // Application rows are protected by FORCE ROW LEVEL SECURITY, and their policy's workspace
    // existence check is itself subject to operator-scoped ontology RLS. The reserved session
    // starts without either setting, so a plain SELECT silently sees zero consumers and lets a
    // breaking publication pass. Bind both inside a short transaction; `true` keeps the settings
    // transaction-local so the pooled session never carries this workspace into another caller.
    let transaction = false;
    try {
      await active.connection`begin`;
      transaction = true;
      await active.connection`select set_config('metaontoos.workspace_id', ${workspaceId}, ${true}), set_config('metaontoos.operator_id', ${this.operatorId}, ${true})`;
      const rows = await active.connection`
        select record
        from metaontoos_application.apps
        where workspace_id = ${workspaceId}
          and record->>'status' = 'published'
          and record->>'modelId' = ${modelId}
        limit ${limit}
      `;
      await active.connection`commit`;
      transaction = false;
      return rows.map(row => row.record as PublishedConsumer);
    } catch (error) {
      if (transaction) {
        try { await active.connection`rollback`; } catch { /* the session is released below */ }
      }
      throw error;
    }
  }

  async readyMappingRuns(workspaceId: string, modelId: string, limit: number): Promise<ReadyMappingRun[]> {
    const active = this.active;
    if (!active || active.workspaceId !== workspaceId) throw new Error('PUBLISH_CONSUMER_PROBE_UNLOCKED');
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new Error('PUBLISH_CONSUMER_PROBE_LIMIT');
    // Mapping rows use the same operator-scoped workspace isolation as applications. Bind both
    // settings on the reserved session so a missing scope cannot silently hide a ready consumer.
    let transaction = false;
    try {
      await active.connection`begin`;
      transaction = true;
      await active.connection`select set_config('metaontoos.workspace_id', ${workspaceId}, ${true}), set_config('metaontoos.operator_id', ${this.operatorId}, ${true})`;
      const rows = await active.connection`
        select id,
          input->'plan'->>'typeId' as type_id,
          input->'plan'->>'datasetId' as dataset_id,
          input->'plan'->'model' as model
        from metaontoos_data.mapping_runs
        where workspace_id = ${workspaceId}
          and status = 'ready'
          and input->'plan'->'model'->>'modelId' = ${modelId}
        limit ${limit}
      `;
      await active.connection`commit`;
      transaction = false;
      return rows.map(row => ({
        id: String(row.id),
        typeId: String(row.type_id ?? ''),
        datasetId: String(row.dataset_id ?? ''),
        // mapping_checks stores the bounded {modelId,version,digest} ref here, never a full
        // definition. Keep the ref intact so the guard compares its digest instead of hashing it.
        model: row.model as ReadyMappingRun['model'],
      }));
    } catch (error) {
      if (transaction) {
        try { await active.connection`rollback`; } catch { /* the session is released below */ }
      }
      throw error;
    }
  }

  private async reserve(deadline: number): Promise<LockConnection> {
    if (Date.now() >= deadline) throw timeoutError();
    const pending = this.client.reserve();
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        pending,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(timeoutError()), deadline - Date.now());
        }),
      ]);
    } catch (error) {
      void pending.then(connection => connection.release()).catch(() => {});
      throw error;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  async close(): Promise<void> {
    if (this.ownsClient) await this.client.end({timeout: 5});
  }
}
