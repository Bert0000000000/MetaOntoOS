import type {AiMethodResource} from '../../contracts/ai.ts';
import type {MethodEdit} from './editor-model.ts';
export interface RetainedMethodEdit{resource:AiMethodResource|null;edit:MethodEdit;committed?:AiMethodResource|null;conflicted?:boolean}
/** Unsubmitted input only, scoped to the host's identity-bound service lifetime. */
export function createMethodEditStore(){const entries=new WeakMap<object,RetainedMethodEdit>();return {get(owner:object){const value=entries.get(owner);return value?structuredClone(value):null;},set(owner:object,value:RetainedMethodEdit){entries.set(owner,structuredClone(value));},clear(owner:object){entries.delete(owner);}};}
export const methodEditStore=createMethodEditStore();
