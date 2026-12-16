import type {RelationType} from './contracts.ts';
import {relationOwner} from './object-release.ts';
import {identifier} from './validation.ts';

/**
 * The owning object type is part of a relation's identity. Canonical models name their source
 * type explicitly; older shared-library models only carry role order, so the first allowed type
 * is the compatibility owner. Validated relation types always have at least one role.
 */
export function relationOwnerTypeId(relation: RelationType): string {
  const owner = relationOwner(relation as unknown as Record<string, unknown>) ?? relation.id;
  identifier(owner);
  return owner;
}
