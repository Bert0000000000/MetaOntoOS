import type {ModelDefinition} from './contracts.ts';

/** The active published version a draft was first saved on top of. Stored in an internal section. */
export type PublishBase={version:string;revision:number;digest:string};
export const PUBLISH_BASE_SECTION='publishBase';

const object=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value);
export const isCanonicalTypeModel=(definition:ModelDefinition):boolean=>
 Array.isArray(definition?.objectTypes)&&definition.objectTypes.length===1&&definition.objectTypes[0]?.id===definition.modelId;

export function readPublishBase(definition:ModelDefinition|undefined):PublishBase|undefined{
 const sections=definition?.sections;
 if(!object(sections))return undefined;
 const raw=sections[PUBLISH_BASE_SECTION];
 if(!object(raw))return undefined;
 const {version,revision,digest}=raw;
 if(typeof version!=='string'||!version||typeof revision!=='number'||!Number.isSafeInteger(revision)||revision<0||typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest))return undefined;
 return {version,revision,digest};
}

/** Return a copy carrying exactly this baseline; inherited baseline sections are overwritten. */
export function withPublishBase(definition:ModelDefinition,base:PublishBase):ModelDefinition{
 const sections=object(definition.sections)?definition.sections:{};
 return {...definition,sections:{...sections,[PUBLISH_BASE_SECTION]:{version:base.version,revision:base.revision,digest:base.digest}}};
}
