import type {AiCatalog,AiService} from '../../contracts/ai.ts';
import type {RetainedMethodEdit} from './edit-session.ts';
export function appendCatalogPage(current:AiCatalog,page:AiCatalog):AiCatalog{const ids=new Set(page.resources.map(record=>record.id));return {...page,resources:[...current.resources.filter(record=>!ids.has(record.id)),...page.resources]};}
/** Applied search and its cursor belong to the same successfully loaded catalogue. */
export async function refreshCatalogSearch(service:Pick<AiService,'list'>,search:string,commit:(page:AiCatalog,search:string)=>void|Promise<void>,signal?:AbortSignal):Promise<void>{const page=await service.list(signal,{search});await commit(page,search);}
/** Membership in page1 is unrelated to current read authority. Preserve original CAS/input/receipt. */
export async function restoreRetainedMethod(service:Pick<AiService,'get'>,session:RetainedMethodEdit|null):Promise<RetainedMethodEdit|null>{if(session?.resource)await service.get(session.resource.id);return session;}
