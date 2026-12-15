import type {ModelDirectory,ModelDirectoryItem,OntologyKernelService} from '../../../contracts/ontology-kernel.ts';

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
 /** Newest saved user draft when a published row is the primary (active) entry for this type. */
 draftVersion?:string;draftRevision?:number;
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
 const draftByModel=new Map<string,ModelDirectoryItem>();
 const rank=(item:ModelDirectoryItem)=> (item.status==='published'?4:0)+(item.active?2:0);
 for(const item of items){
  if(isInternalWorkingCopy(item)||isInternalWorkspaceContainer(item)){hiddenInternal++;continue;}
  if(item.status==='draft'){const existing=draftByModel.get(item.modelId);if(!existing||item.revision>existing.revision)draftByModel.set(item.modelId,item);}
  const current=byModel.get(item.modelId);
  if(!current||rank(item)>rank(current))byModel.set(item.modelId,item);
 }
 const rows=[...byModel.values()].map((item):TypeDirectoryRow=>{
  const draft=item.status==='published'?draftByModel.get(item.modelId):undefined;
  return {modelId:item.modelId,version:item.version,revision:item.revision,status:item.status,active:item.active,
   ...(typeof item.objectTypeId==='string'&&item.objectTypeId.trim()?{objectTypeId:item.objectTypeId}:{}),
   ...(typeof item.objectTypeName==='string'&&item.objectTypeName.trim()?{objectTypeName:item.objectTypeName.trim()}:{}),
   ...(draft?{draftVersion:draft.version,draftRevision:draft.revision}:{})};
 })
  .sort((left,right)=>left.modelId.localeCompare(right.modelId,'zh-CN'));
 return {rows,hiddenInternal};
}

/** Client page size for the object-type-first landing. */
export const TYPE_DIRECTORY_PAGE_SIZE=12;
/** Bounded kernel scan for the type-first landing; 40 pages x 50 versions = 2000 versions. */
export const TYPE_DIRECTORY_MAX_PAGES=40;

export interface TypeDirectoryListing{
 rows:TypeDirectoryRow[];
 hiddenInternal:number;
 totalVersions:number;
 dataRevision:string;
 totalPages:number;
}

/**
 * Build the object-type-first landing from the WHOLE bounded kernel directory.
 *
 * The kernel directory is paginated by model VERSION, not by object type. Grouping each raw page
 * in isolation shows a type's old and active versions on adjacent pages, duplicates rows and makes
 * the page count describe versions instead of types. The landing therefore pins one dataRevision
 * across all pages, groups once globally, and paginates the resulting type rows in the browser.
 */
export async function loadTypeDirectory(
 service:Pick<OntologyKernelService,'models'>,
 {pageSize=50,maxPages=TYPE_DIRECTORY_MAX_PAGES,signal}:{pageSize?:number;maxPages?:number;signal?:AbortSignal}={},
):Promise<TypeDirectoryListing>{
 if(!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>50)throw Error('对象类型目录分页大小无效。');
 const first=await service.models({page:1,pageSize},signal);
 const rawPages=Math.max(1,first.pagination.totalPages);
 if(rawPages>maxPages)throw Object.assign(Error(`本体模型目录超过 ${maxPages} 页，暂无法完整汇总对象类型；请先审计或缩小目录范围。`),{code:'MODEL_DIRECTORY_TOO_LARGE'});
 const rest=rawPages>1?await Promise.all(Array.from({length:rawPages-1},(_,index)=>service.models({page:index+2,pageSize,dataRevision:first.dataRevision},signal))):[];
 if(rest.some(page=>page.dataRevision!==first.dataRevision))throw Object.assign(Error('对象类型目录在读取期间发生变化，请重新读取。'),{code:'MODEL_DIRECTORY_CHANGED'});
 const items=[...first.items,...rest.flatMap(page=>page.items)];
 const {rows,hiddenInternal}=typeDirectoryRows(items);
 return {
  rows,hiddenInternal,totalVersions:items.length,dataRevision:first.dataRevision,
  totalPages:Math.max(1,Math.ceil(rows.length/TYPE_DIRECTORY_PAGE_SIZE)),
 };
}
