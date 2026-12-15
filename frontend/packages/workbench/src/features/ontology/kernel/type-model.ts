import type {OntologyModel,OntologyObject} from '../../../contracts/ontology.ts';
import {identifier} from '../../../services/model-contract-validation.ts';
import {isRecord,normalizeOntologyModel} from '../../../services/modeling-helpers.ts';

/**
 * ADR 0024: the ontology **is** the object type.
 *
 * A kernel model is a container `(modelId, version)`; for a type model the container is the type
 * itself, so `objectTypes` holds exactly one type whose id equals `modelId`. Everything a new
 * ontology needs is created here in one step: no generated `object-*` placeholder and no separate
 * container id that the user has to type into a later page.
 */
export const DEFAULT_TYPE_VERSION='1.0';

/** Refusal shown when a draft would publish more than one object type as one ontology. */
export const TYPE_MODEL_MULTIPLE_OBJECTS='本体就是一个对象类型；请只保留一个对象类型，或先移除多余对象。';
/** Why the object-creation entry is unavailable inside a type model. */
export const TYPE_MODEL_SINGLE_OBJECT='本体只包含一个对象类型；请编辑当前对象类型。';
/** Why the sole object of a type model cannot be deleted from its object tree. */
export const TYPE_MODEL_DELETE_LOCKED='一个本体只包含一个对象类型，不能删除唯一对象；如需下架类型，请通过类型退役流程。';
/** User versions may not enter the reserved internal working-copy channel. */
export const TYPE_MODEL_RESERVED_VERSION='以 auto- 开头的版本标识保留给内部工作副本，属于系统保留通道；请使用普通版本号，例如 1.2。';
/** Single source for the reserved internal version prefix on the browser side. */
export const isReservedInternalVersion=(version:string):boolean=>version.startsWith('auto-');
/** Public identifier rule aligned with the kernel's `publicSemanticId`. */
export const INVALID_TYPE_IDENTIFIER='本体标识须为 1–128 个 ASCII 字符，不能包含空格、控制字符、% 或路径符号。';
export const TYPE_NAME_REQUIRED='请填写本体名称。';
export const TYPE_NAME_TOO_LONG='本体名称最长 120 字。';

/**
 * The kernel id travels through URL paths and query keys, so it must stay URL-safe. The kernel
 * accepts any non-empty trimmed string without control characters/`%`/`\`; the browser is
 * deliberately stricter (printable ASCII, no path separator) so a created type is always readable
 * through the per-type routes that build `/models/{modelId}/versions/{version}`.
 */
export function typeIdentifier(value:unknown):string|undefined {
 if(typeof value!=='string')return undefined;
 const text=value.trim();
 if(!text||text.length>128||!/^[\x21-\x7E]+$/.test(text)||/[%\\/]/.test(text))return undefined;
 return identifier(text)?text:undefined;
}

/** Machine key of the single object type; never empty, never a generated `object-*` id. */
const keyify=(value:string)=>value.normalize('NFKD').replace(/[^A-Za-z0-9]+/g,'_').replace(/^_+|_+$/g,'').replace(/_+/g,'_').slice(0,100).toLowerCase();
export function typeKey(explicit:string|undefined,name:string,modelId:string):string {
 for(const candidate of [explicit??'',name,modelId]){const key=keyify(candidate);if(key)return key;}
 return 'object_type';
}

/** The empty workbench model of a brand-new object type: one object, every other partition empty. */
export function emptyTypeModel(modelId:string,name:string,key:string):OntologyModel {
 const object:OntologyObject={id:modelId,name,key,parentId:'',description:'',identifier:'',lifecycle:['active','inactive'],semanticRefs:[],properties:[]};
 return normalizeOntologyModel({schemaVersion:2,working:{objects:[object],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},semantics:{items:[]},releases:[]});
}

/** True when the editor holds exactly the one object type that is this ontology. */
export function isTypeModel(model:OntologyModel|undefined,modelId:string|undefined):boolean {
 if(!model||!modelId)return false;
 const objects=Array.isArray(model.working?.objects)?model.working.objects:[];
 return objects.length===1&&objects[0].id===modelId;
}

/**
 * Keys that carry object references inside the workbench model. `id` is deliberately absent: only
 * the single object's id is rewritten explicitly, never a relation/property id that happens to
 * equal the old object id.
 */
const OBJECT_REFERENCE_KEYS=new Set(['objectId','from','to','parentId','targetObjectId','referenceObjectId']);
function rewriteObjectReferences(value:unknown,from:string,to:string):void {
 if(Array.isArray(value)){for(const item of value)rewriteObjectReferences(item,from,to);return;}
 if(!isRecord(value))return;
 for(const [key,item] of Object.entries(value)){
  if(typeof item==='string'&&OBJECT_REFERENCE_KEYS.has(key)&&item===from){value[key]=to;continue;}
  rewriteObjectReferences(item,from,to);
 }
}

/**
 * Safe one-time rewrite of a legacy single-object draft (`object-<uuid>`) onto the type identity.
 * Relations (`from`/`to`), actions, flows, bindings, rules and parent links follow the object, so
 * the saved definition has no dangling reference. Historical/published models never reach here.
 */
export function adoptObjectTypeIdentity(model:OntologyModel,modelId:string):OntologyModel {
 const objects=Array.isArray(model.working?.objects)?model.working.objects:[];
 if(objects.length!==1||objects[0].id===modelId)return model;
 const from=objects[0].id;
 const next=structuredClone(model);
 rewriteObjectReferences(next.working,from,modelId);
 next.working.objects[0].id=modelId;
 return next;
}
