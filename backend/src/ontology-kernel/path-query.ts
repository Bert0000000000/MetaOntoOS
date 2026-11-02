import type {RelationRecord} from './contracts.ts';

/**
 * Bounded, deterministic search for simple paths between two objects.
 *
 * Nodes are object identities; an edge is a relation and every other participant of that relation
 * is a neighbour, so a ternary relation is traversable from any of its ends. Paths never repeat an
 * object or a relation, which keeps the enumeration finite without relying on the store's ordering.
 *
 * This function only finds candidates. Whether a candidate may be shown is decided later, per
 * object and per relation, by the same field-level authorizer every other read uses.
 */
export const PATH_LIMITS = {maxDepth: 4, maxPaths: 20, maxExpansions: 2000} as const;

export interface ObjectPath {objects: string[]; relations: RelationRecord[]}
export interface PathSearch {paths: ObjectPath[]; truncated: boolean}

export function findObjectPaths(relations: RelationRecord[], input: {from: string; to: string; maxDepth: number; limit: number}): PathSearch {
  if (input.from === input.to) return {paths: [], truncated: false};
  const adjacency = new Map<string, Array<{relation: RelationRecord; others: string[]}>>();
  for (const relation of relations) {
    const ids = [...new Set(relation.participants.map(participant => participant.objectId))];
    for (const id of ids) {
      const others = ids.filter(other => other !== id);
      if (!others.length) continue;
      const steps = adjacency.get(id) ?? [];
      steps.push({relation, others});
      adjacency.set(id, steps);
    }
  }
  if (!adjacency.has(input.from) || !adjacency.has(input.to)) return {paths: [], truncated: false};

  const paths: ObjectPath[] = [], objects: string[] = [input.from], edges: RelationRecord[] = [];
  const usedRelations = new Set<string>(), seenObjects = new Set<string>([input.from]);
  let expansions = 0, truncated = false;

  const visit = (current: string): boolean => {
    if (edges.length >= input.maxDepth) return true;
    for (const step of adjacency.get(current) ?? []) {
      if (usedRelations.has(step.relation.relationId)) continue;
      for (const neighbour of step.others) {
        if (++expansions > PATH_LIMITS.maxExpansions) { truncated = true; return false; }
        if (seenObjects.has(neighbour)) continue;
        objects.push(neighbour); edges.push(step.relation); usedRelations.add(step.relation.relationId); seenObjects.add(neighbour);
        if (neighbour === input.to) {
          paths.push({objects: [...objects], relations: [...edges]});
          if (paths.length >= input.limit) truncated = true;
        } else if (!visit(neighbour)) {
          return false;
        }
        seenObjects.delete(neighbour); usedRelations.delete(step.relation.relationId); edges.pop(); objects.pop();
        if (paths.length >= input.limit) return false;
      }
    }
    return true;
  };
  visit(input.from);
  return {paths, truncated};
}
