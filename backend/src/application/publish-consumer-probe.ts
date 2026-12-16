import postgres from 'postgres';
import type {RuntimeConfig} from '../config.ts';
import type {PublishedConsumer, PublishConsumerProbe} from '../ontology-kernel/publish-consumer-guard.ts';
import {workspaceAssetsLockKey} from '../data/asset-lock.ts';

type LockQuery = (strings: TemplateStringsArray, ...values: unknown[]) => PromiseLike<readonly Record<string, unknown>[]>;
type LockConnection = LockQuery & {release(): void};
type LockClient = {reserve(): Promise<LockConnection>; end(options?: {timeout?: number}): Promise<void>};

const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, Math.max(1, ms)));
const timeoutError = () => new Error('PUBLISH_CONSUMER_LOCK_TIMEOUT');

/**
 * Dedicated PostgreSQL session for serialising model activation against application publication.
 *
 * Application writes hold the shared form of `application-assets-v1:<workspace>` for their whole
 * transaction. A publish guard reserves a separate PostgreSQL client (never the application pool),
 * holds the exclusive form across verification and the kernel commit, and only uses that reserved
 * session for its own read query. This prevents a same-pool deadlock between the lock holder and
 * the guarded transaction.
 */
export class PostgresPublishConsumerProbe implements PublishConsumerProbe {
  private readonly client: LockClient;
  private readonly ownsClient: boolean;
  private readonly timeoutMs: number;
  private readonly retryMs: number;
  private active?: {workspaceId: string; connection: LockConnection};

  constructor(config: Pick<RuntimeConfig, 'databaseUrl'>, options: {timeoutMs?: number; retryMs?: number; maxConnections?: number; client?: LockClient} = {}) {
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.retryMs = options.retryMs ?? 50;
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
    const rows = await active.connection`
      select record
      from metaontoos_application.apps
      where workspace_id = ${workspaceId}
        and record->>'status' = 'published'
        and record->>'modelId' = ${modelId}
      limit ${limit}
    `;
    return rows.map(row => row.record as PublishedConsumer);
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
