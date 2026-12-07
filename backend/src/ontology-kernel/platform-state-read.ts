import postgres from 'postgres';
import type {RuntimeConfig} from '../config.ts';

export interface PlatformStateObject {
  objectId: string;
  typeId: string;
  values: Record<string, unknown>;
}

/** Read-only overlay of application platform state onto semantic object reads. */
export interface PlatformStateReader {
  read(workspaceId: string, objects: PlatformStateObject[]): Promise<Map<string, Record<string, string | number | boolean>>>;
  close?(): Promise<void>;
}

/**
 * Application actions write platform properties to `metaontoos_data.object_state` (ADR: platform
 * authority is separate from the source facts in Neo4j). Semantic object reads must overlay those
 * values, otherwise a successful execution receipt is followed by the old source value.
 *
 * `object_state.object_id` is the object *type* id; the instance identity lives in
 * `business_identity_key` as the exact tuple declared by the model identity rule. We match the
 * tuple against the object's current values instead of trusting a second, drifting key store.
 */
export class PostgresPlatformStateReader implements PlatformStateReader {
  private readonly client: ReturnType<typeof postgres>;
  private readonly operatorId: string;
  constructor(config: RuntimeConfig) {
    this.client = postgres(config.databaseUrl, { max: 2, onnotice: () => {} });
    this.operatorId = config.operatorId;
  }
  async read(workspaceId: string, objects: PlatformStateObject[]): Promise<Map<string, Record<string, string | number | boolean>>> {
    const result = new Map<string, Record<string, string | number | boolean>>();
    const typeIds = [...new Set(objects.map((object) => object.typeId))].slice(0, 100);
    if (!typeIds.length) return result;
    const rows = await this.client.begin(async (tx) => {
      await tx`select set_config('metaontoos.workspace_id',${workspaceId},true),set_config('metaontoos.operator_id',${this.operatorId},true)`;
      return tx`
        select object_id, business_identity_key, platform_values
        from metaontoos_data.object_state
        where workspace_id = ${workspaceId} and object_id = any(${typeIds})
        order by object_id, revision desc`;
    }) as unknown as Array<{
      object_id: string;
      business_identity_key: string;
      platform_values: Record<string, string | number | boolean> | null;
    }>;
    for (const object of objects) {
      if (result.has(object.objectId)) continue;
      for (const row of rows) {
        if (row.object_id !== object.typeId || !row.platform_values) continue;
        let identity: unknown;
        try { identity = JSON.parse(row.business_identity_key); } catch { continue; }
        if (!Array.isArray(identity) || !identity.length) continue;
        const matches = identity.every((part) => {
          if (!Array.isArray(part) || part.length < 3) return false;
          const [propertyId, , value] = part;
          if (typeof propertyId !== 'string') return false;
          const current = object.values[propertyId];
          return current !== undefined && current !== null && String(current) === String(value);
        });
        if (matches) { result.set(object.objectId, row.platform_values); break; }
      }
    }
    return result;
  }
  close(): Promise<void> {
    return this.client.end({ timeout: 5 });
  }
}
