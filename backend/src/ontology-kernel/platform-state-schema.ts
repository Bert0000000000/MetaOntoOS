import type {ModelDefinition} from './contracts.ts';
import {platformStateFingerprints,type PlatformStateFingerprints} from '../data/object-state.ts';

type JsonRecord=Record<string,unknown>;
const isRecord=(value:unknown):value is JsonRecord=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
const records=(value:unknown):JsonRecord[]=>Array.isArray(value)?value.filter(isRecord):[];

/** Formal release log of a kernel model definition, with the legacy source-mirrored fallback. */
export function releaseLog(definition:ModelDefinition|undefined|null):JsonRecord[]{
 if(!definition)return [];
 const sections=isRecord(definition.sections)?definition.sections:{};
 const own=records(sections.releases);
 if(own.length)return own;
 const source=isRecord(sections.source)?sections.source:{};
 return records(source.releases);
}

/** Latest non-deleted formal release of one object type, in log order. */
export function latestFormalRelease(definition:ModelDefinition|undefined|null,objectId:string):JsonRecord|null{
 if(!definition)return null;
 const releases=releaseLog(definition).filter(release=>release.objectId===objectId&&release.deleted!==true&&(release.publication===undefined||release.publication==='formal')&&release.simulated!==true);
 return releases.at(-1)??null;
}

export interface ReleaseStateSchema extends PlatformStateFingerprints{objectId:string;releaseVersion:string;semantics:readonly unknown[]}

/**
 * State schema of one frozen object release, using the same fingerprint functions as
 * `openObjectStateSession`, so a reader and a writer can never agree on a different schema.
 * Returns null when the release has no enabled identity rule (state is not possible for it).
 */
export function releaseStateSchema(release:JsonRecord|null,objectId:string):ReleaseStateSchema|null{
 if(!release)return null;
 const snapshot=isRecord(release.snapshot)?release.snapshot:null;
 if(!snapshot)return null;
 const object=records(snapshot.objects).find(item=>item.id===objectId);
 if(!object)return null;
 const rawFields=records(object.properties);
 const rules=records(snapshot.identityRules).filter(rule=>rule.objectId===objectId&&rule.runtime!=null);
 if(rules.length!==1)return null;
 const semantics=isRecord(snapshot.semantics)?records(snapshot.semantics.items):[];
 const fields=rawFields.map(field=>({...field,type:field.type??field.kind}));
 const fingerprints=platformStateFingerprints(rules[0] as {id:string;keys:string[]},fields as never,semantics as never);
 return {objectId,releaseVersion:String(release.version??''),semantics,...fingerprints};
}
