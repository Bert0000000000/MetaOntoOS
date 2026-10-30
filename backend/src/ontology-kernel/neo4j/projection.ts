import {Neo4jClient,type ClientOptions} from './client.ts';

/**
 * Derived graph projection: the traversal index the ADR says may be rebuilt wholesale.
 *
 * It materialises one `:OntoKernelDerived` node per (relation type, role, allowed object type) so a
 * reader can answer "which object types may this relation touch" without walking roles. Every fact
 * in it is derived from authority nodes, so deleting it loses nothing: {@link rebuild} recreates it
 * from the published model.
 *
 * The separation is structural, not conventional — derived nodes carry their own label and no
 * authority ever points at them, so `clear()` cannot damage the model even if it runs mid-write.
 */
export class DerivedProjection {
  private readonly client: Neo4jClient;
  constructor(private readonly options: ClientOptions & {namespace: string}) {
    if (!options.namespace) throw new Error('MISSING_NAMESPACE');
    this.client = new Neo4jClient(options);
  }

  /** Drops and rebuilds the projection for one workspace. Returns how many facts it materialised. */
  async rebuild(workspaceId: string): Promise<{facts: number}> {
    await this.clear(workspaceId);
    return this.client.transaction(async tx => {
      const rows = await tx.query(
        `MATCH (t:OntoKernelRelationType {namespace:$namespace,workspaceId:$workspaceId})-[:HAS_ROLE]->(r:OntoKernelRoleDefinition)
              -[:ALLOWS_TYPE]->(o:OntoKernelObjectType)
         MERGE (d:OntoKernelDerived {namespace:$namespace,workspaceId:$workspaceId,key:t.key + '|' + r.id + '|' + o.key})
         SET d.relationType=t.id, d.roleId=r.id, d.objectType=o.id
         RETURN count(d) AS facts`,
        {namespace: this.options.namespace, workspaceId},
      );
      return {facts: Number(rows[0]?.facts ?? 0)};
    });
  }

  /** Removes every derived node in this workspace. Authority nodes are untouched by construction. */
  async clear(workspaceId: string): Promise<number> {
    return this.client.transaction(async tx => {
      // The Query API rejects results it cannot decode, so the mutation reports what it removed.
      const rows = await tx.query('MATCH (d:OntoKernelDerived {namespace:$namespace,workspaceId:$workspaceId}) WITH collect(d) AS nodes FOREACH (n IN nodes | DETACH DELETE n) RETURN size(nodes) AS removed', {namespace: this.options.namespace, workspaceId});
      return Number(rows[0]?.removed ?? 0);
    });
  }

  async count(workspaceId: string): Promise<number> {
    return this.client.transaction(async tx => {
      const rows = await tx.query('MATCH (d:OntoKernelDerived {namespace:$namespace,workspaceId:$workspaceId}) RETURN count(d) AS facts', {namespace: this.options.namespace, workspaceId});
      return Number(rows[0]?.facts ?? 0);
    });
  }
}
