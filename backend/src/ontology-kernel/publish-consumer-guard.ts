import {DomainError} from '../ontology/domain.ts';
import type {ModelDefinition} from './contracts.ts';
import type {OntologySnapshot} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import type {ApplicationSelection} from '../../../frontend/packages/workbench/src/contracts/application.mjs';
import {workbenchModelFromDefinition} from '../../../frontend/packages/workbench/src/services/ontology-workbench-projection.ts';
import {DEFINITION_PIN_VERSION, definitionScope, fingerprint, resolveProvider, wholeModelDefinition} from '../application/provider.ts';

/** The published-application fields needed to decide whether a model activation would strand it. */
export type PublishedConsumer = {
  id: string;
  name: string;
  status: 'published';
  modelId: string;
  modelVersion: string;
  objectId: string;
  objectVersion: string;
  actionId: string;
  flowId: string;
  publishedDefinition: string | null;
  publishedDefinitionVersion?: number;
};

/**
 * The probe owns the same PostgreSQL session advisory lock that application asset transactions
 * take in shared mode. The guard's callback (verification and the kernel commit) therefore runs
 * while no application can be published between the check and the activation.
 */
export interface PublishConsumerProbe {
  withExclusivePublicationLock<T>(workspaceId: string, run: () => Promise<T>): Promise<T>;
  publishedApplications(workspaceId: string, modelId: string, limit: number): Promise<PublishedConsumer[]>;
  close?(): Promise<void>;
}

export type PublishConsumerVerdict =
  | {ok: true; checked: number}
  | {ok: false; code: 'PUBLISH_APPLICATION_IN_USE' | 'PUBLISH_CONSUMER_CHECK_UNAVAILABLE'; message: string; blocking?: Array<{id: string; name: string}>};

export interface VerifyPublishConsumersInput {
  workspaceId: string;
  modelId: string;
  previousDefinition: ModelDefinition | null;
  nextDefinition: ModelDefinition;
  /** Read one immutable published definition for a legacy whole-model pin. */
  readLegacy(modelId: string, version: string): Promise<ModelDefinition | null>;
}

export type PublishConsumerGuardLike = Pick<PublishConsumerGuard, 'withPublicationLock' | 'verify'> & {close?(): Promise<void>};

const unavailable: Extract<PublishConsumerVerdict, {ok: false}> = {
  ok: false,
  code: 'PUBLISH_CONSUMER_CHECK_UNAVAILABLE',
  message: '无法核对已发布应用的兼容性，本次发布已拒绝，请稍后重试。',
};

const snapshotOf = (definition: ModelDefinition): OntologySnapshot => ({
  schemaVersion: 1,
  revision: 0,
  updatedAt: '1970-01-01T00:00:00.000Z',
  source: 'database',
  model: workbenchModelFromDefinition(definition),
});

const consumerLabel = (app: PublishedConsumer): string => {
  const name = typeof app.name === 'string' ? app.name.replace(/[\p{Cc}\p{Cs}]/gu, ' ').trim().slice(0, 80) : '';
  return name || String(app.id).slice(0, 80);
};

/**
 * Pre-commit publication guard for published workbench applications.
 *
 * Applications follow the active model snapshot. An app is affected only when its capability is
 * usable against the previously active snapshot and would cease to be usable against the candidate.
 * Apps that were already stale before this publication do not block a repair or another change.
 * Data-service consumers pin an immutable model version and are intentionally not considered here.
 */
export class PublishConsumerGuard {
  constructor(private readonly probe: PublishConsumerProbe, private readonly maxApps = 500) {}

  withPublicationLock<T>(workspaceId: string, run: () => Promise<T>): Promise<T> {
    return this.probe.withExclusivePublicationLock(workspaceId, run);
  }

  async verify(input: VerifyPublishConsumersInput): Promise<PublishConsumerVerdict> {
    if (!input.previousDefinition) return {ok: true, checked: 0};
    try {
      const apps = await this.probe.publishedApplications(input.workspaceId, input.modelId, this.maxApps + 1);
      if (apps.length > this.maxApps) {
        console.error('PUBLISH_CONSUMER_GUARD_LIMIT', JSON.stringify({workspaceId: input.workspaceId, modelId: input.modelId, maxApps: this.maxApps}));
        return unavailable;
      }
      const previous = snapshotOf(input.previousDefinition);
      const next = snapshotOf(input.nextDefinition);
      const legacy = new Map<string, ModelDefinition | null>();
      const readLegacy = async (modelId: string, version: string) => {
        const key = `${modelId}\u0000${version}`;
        if (!legacy.has(key)) legacy.set(key, await input.readLegacy(modelId, version));
        return legacy.get(key) ?? null;
      };
      const pinCurrent = async (app: PublishedConsumer, snapshot: OntologySnapshot, selection: ApplicationSelection, resolvedDefinition: string) => {
        if (app.publishedDefinition === resolvedDefinition) return true;
        if (!app.publishedDefinition) return false;
        if ((app.publishedDefinitionVersion ?? 1) >= DEFINITION_PIN_VERSION) return false;
        if (app.publishedDefinition === wholeModelDefinition(snapshot)) return true;
        const pinned = await readLegacy(app.modelId, app.modelVersion);
        if (!pinned) return false;
        const pinnedSnapshot: OntologySnapshot = {...snapshot, model: workbenchModelFromDefinition(pinned)};
        if (app.publishedDefinition !== wholeModelDefinition(pinnedSnapshot)) return false;
        return fingerprint(definitionScope(pinnedSnapshot, selection)) === resolvedDefinition;
      };
      const blocking: Array<{id: string; name: string}> = [];
      let checked = 0;
      for (const app of apps) {
        const selection: ApplicationSelection = {
          objectId: app.objectId,
          version: app.objectVersion,
          actionId: app.actionId,
          flowId: app.flowId,
        };
        let previousResolved: ReturnType<typeof resolveProvider>;
        try {
          previousResolved = resolveProvider(previous, selection);
        } catch (error) {
          if (error instanceof DomainError) continue;
          throw error;
        }
        if (!await pinCurrent(app, previous, selection, previousResolved.definition)) continue;
        checked++;
        let stillUsable = false;
        try {
          const nextResolved = resolveProvider(next, selection);
          stillUsable = await pinCurrent(app, next, selection, nextResolved.definition);
        } catch (error) {
          if (!(error instanceof DomainError)) throw error;
        }
        if (!stillUsable) blocking.push({id: String(app.id).slice(0, 128), name: consumerLabel(app)});
      }
      if (!blocking.length) return {ok: true, checked};
      const names = blocking.slice(0, 3).map(app => `「${app.name}」`).join('、');
      const more = blocking.length > 3 ? `等 ${blocking.length} 个应用` : '';
      return {
        ok: false,
        code: 'PUBLISH_APPLICATION_IN_USE',
        message: `发布后将使已发布应用${names}${more}无法继续使用。请先调整应用配置或退役这些应用，再发布该版本。`,
        blocking,
      };
    } catch (error) {
      console.error('PUBLISH_CONSUMER_GUARD_UNAVAILABLE', JSON.stringify({workspaceId: input.workspaceId, modelId: input.modelId, error: String((error as Error)?.message ?? error)}));
      return unavailable;
    }
  }

  async close(): Promise<void> {
    await this.probe.close?.();
  }
}
