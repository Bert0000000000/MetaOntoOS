import type {ModelDirectory,ModelDirectoryItem} from '../../../contracts/ontology-kernel.ts';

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

/**
 * `auto-*` containers are internal working copies written by recognition adoption and automatic
 * registration, never user-named ontology versions. `revision`/`dataRevision`/semantic frozen
 * copies are not versions either, so the user-visible version list must exclude them by name.
 */
export const isInternalWorkingCopy = (item: { version?: unknown }): boolean =>
  typeof item.version === 'string' && item.version.startsWith('auto-');

/**
 * Split one directory page into user-facing ontology versions and internal working copies.
 * Callers keep the kernel pagination counts as-is and show the internal copies in a separate,
 * explicitly non-version region, so no page count double-counts a hidden container.
 */
export function splitInternalVersions<T extends { version?: unknown }>(items: T[]): { visible: T[]; internal: T[] } {
  const visible: T[] = [];
  const internal: T[] = [];
  for (const item of items) {
    if (isInternalWorkingCopy(item)) internal.push(item);
    else visible.push(item);
  }
  return { visible, internal };
}

export interface TypeDirectoryRow{
 modelId:string;version:string;revision:number;status:'draft'|'published';active:boolean;
 objectTypeId?:string;objectTypeName?:string;
}

/** Legacy workspace containers are storage identities, never user-visible object types. */
const isInternalWorkspaceContainer=(item:ModelDirectoryItem):boolean=>
 item.modelId==='cloud-platform'&&!item.objectTypeId&&!item.objectTypeName;

/**
 * Project the kernel directory as one row per user-manageable object type. Internal adoption
 * working copies (`auto-*`) and the legacy workspace container stay out of the type list; a
 * published active version wins over published history and drafts for the same type.
 */
export function typeDirectoryRows(items: readonly ModelDirectoryItem[]): {rows:TypeDirectoryRow[];hiddenInternal:number} {
 let hiddenInternal=0;
 const byModel=new Map<string,ModelDirectoryItem>();
 const rank=(item:ModelDirectoryItem)=> (item.status==='published'?4:0)+(item.active?2:0);
 for(const item of items){
  if(isInternalWorkingCopy(item)||isInternalWorkspaceContainer(item)){hiddenInternal++;continue;}
  const current=byModel.get(item.modelId);
  if(!current||rank(item)>rank(current))byModel.set(item.modelId,item);
 }
 const rows=[...byModel.values()].map((item):TypeDirectoryRow=>({modelId:item.modelId,version:item.version,revision:item.revision,status:item.status,active:item.active,
  ...(typeof item.objectTypeId==='string'&&item.objectTypeId.trim()?{objectTypeId:item.objectTypeId}:{}),
  ...(typeof item.objectTypeName==='string'&&item.objectTypeName.trim()?{objectTypeName:item.objectTypeName.trim()}:{})}))
  .sort((left,right)=>left.modelId.localeCompare(right.modelId,'zh-CN'));
 return {rows,hiddenInternal};
}
