import type {SemanticCatalog,SemanticCatalogModel} from '../contracts/semantic-data.ts';

/**
 * Whether the catalog was produced by a backend that emits the additive `workspaceActive` field.
 * A catalog that omits it everywhere is an older response and keeps the legacy `active` selection.
 */
export function declaresWorkspaceActive(models:readonly SemanticCatalogModel[]):boolean{
 return models.some(item=>typeof item.workspaceActive==='boolean');
}

/**
 * The platform's current model for this workspace.
 *
 * The marker is authoritative whenever the backend declares it, even when every entry is `false`:
 * an explicit "no workspace model" must never be replaced by another model id's active pointer.
 * Only a catalog that omits the field entirely falls back to the legacy per-model `active` flag.
 */
export function workspaceActiveModel(models:readonly SemanticCatalogModel[]):SemanticCatalogModel|undefined{
 const marked=models.find(item=>item.workspaceActive===true);
 if(marked)return marked;
 return declaresWorkspaceActive(models)?undefined:models.find(item=>item.active);
}

/** Index of the platform current model, or -1 when the catalog explicitly has none. */
export function workspaceActiveIndex(models:readonly SemanticCatalogModel[]):number{
 const marked=models.findIndex(item=>item.workspaceActive===true);
 if(marked>=0)return marked;
 return declaresWorkspaceActive(models)?-1:models.findIndex(item=>item.active);
}

/** Whether this entry may be labelled as the platform's current model. */
export function isWorkspaceActive(item:SemanticCatalogModel,declared:boolean):boolean{
 return declared?item.workspaceActive===true:item.active;
}

export type {SemanticCatalog};
