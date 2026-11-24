import type {ModelDirectory} from '../../../contracts/ontology-kernel.ts';

/**
 * The version records that belong to one ontology. Publishing surfaces scope the kernel directory
 * to the ontology being edited, so other model containers never appear as a pickable level.
 *
 * A version is a revision of *this* ontology; a model container other than the edited one is not a
 * version and must not be offered as one.
 */
export function ownModelDirectory(directory: ModelDirectory | undefined, modelId: string): ModelDirectory | undefined {
  if (!directory) return undefined;
  const items = directory.items.filter((item) => !modelId || item.modelId === modelId);
  return {
    ...directory,
    items,
    pagination: { ...directory.pagination, total: items.length, totalPages: 1 },
  };
}
