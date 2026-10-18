import type { OntologySnapshot } from '../../contracts/ontology.ts';
import type { ModelingCommand,PublicationTarget,PublicationCheck,DefinitionCollection } from '../../contracts/ontology-modeling.ts';
import {validPublicationVersion} from '../../services/object-publication.ts';
export interface PublicationIntent {target:PublicationTarget;version:string;scope:string;changeNote:string;ack:boolean;check:PublicationCheck|null}
export function publicationCommand(review:PublicationIntent,snapshot:OntologySnapshot):ModelingCommand|null{
  const check=review.check,target=review.target;
  if((target.kind!=='object'&&target.kind!=='restore-object')||!target.objectId.trim())return null;
  const sameTarget=check?.target.kind===target.kind&&(target.kind==='object'&&check.target.kind==='object'&&check.target.objectId===target.objectId||target.kind==='restore-object'&&check.target.kind==='restore-object'&&check.target.objectId===target.objectId&&check.target.version===target.version);
  if(!check||!sameTarget||check.revision!==snapshot.revision||!check.canPublish||check.breaking&&!review.ack)return null;
  if(target.kind==='restore-object')return target.version.trim()?{type:'restore-object-release',objectId:target.objectId,version:target.version,reviewToken:check.reviewToken,acknowledgeBreaking:review.ack}:null;
  if(!validPublicationVersion(review.version)||!review.scope.trim()||!review.changeNote.trim())return null;
  const input={version:review.version,scope:review.scope,changeNote:review.changeNote,reviewToken:check.reviewToken,acknowledgeBreaking:review.ack};
  return {type:'publish-object',objectId:target.objectId,...input};
}
export function removalCommand(intent:{action:'delete'|'deprecate'|'activate';collection:Exclude<DefinitionCollection,'objects'>|'semantics';id:string}):ModelingCommand{
  if(intent.action!=='delete')return {type:'set-semantic-deprecated',id:intent.id,deprecated:intent.action==='deprecate'};
  return intent.collection==='semantics'?{type:'delete-semantic',id:intent.id}:{type:'delete-definition',collection:intent.collection,id:intent.id};
}
