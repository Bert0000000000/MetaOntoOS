import type {AiCatalog,AiService,AiKind} from '../../contracts/ai.ts';
import type {RetainedMethodEdit} from './edit-session.ts';
export function catalogSearchForKind(applied:{kind:AiKind;search:string},kind:AiKind){return applied.kind===kind?applied.search:'';}
export function appendCatalogPage(current:AiCatalog,page:AiCatalog):AiCatalog{const ids=new Set(page.resources.map(record=>record.id));return {...page,resources:[...current.resources.filter(record=>!ids.has(record.id)),...page.resources]};}
/** Applied search and its cursor belong to the same successfully loaded catalogue. */
export async function refreshCatalogSearch(service:Pick<AiService,'list'>,search:string,commit:(page:AiCatalog,search:string)=>void|Promise<void>,signal?:AbortSignal,kind?:AiKind):Promise<void>{const page=await service.list(signal,{search,...(kind?{kind}:{})});await commit(page,search);}
/** Membership in page1 is unrelated to current read authority. Preserve original CAS/input/receipt. */
export async function restoreRetainedMethod(service:Pick<AiService,'get'>,session:RetainedMethodEdit|null):Promise<RetainedMethodEdit|null>{if(session?.resource){const current=await service.get(session.resource.id),kind=session.resource.kind??session.kind;if(kind&&current.kind!==kind)throw Error('资源类型已变化，保留输入但不能恢复为其他类型的编辑。');}return session;}
