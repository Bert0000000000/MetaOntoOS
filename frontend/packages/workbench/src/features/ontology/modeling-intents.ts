import type { OntologySnapshot } from '../../contracts/ontology.ts';
import type { ModelingCommand,PublicationTarget,PublicationCheck,DefinitionCollection } from '../../contracts/ontology-modeling.ts';
export interface PublicationIntent {target:PublicationTarget;version:string;scope:string;changeNote:string;ack:boolean;check:PublicationCheck|null}
export function publicationCommand(review:PublicationIntent,snapshot:OntologySnapshot):ModelingCommand|null{
  const check=review.check,target=review.target;
  const sameTarget=check?.target.kind===target.kind&&(target.kind==='model'||target.kind==='semantic'&&check.target.kind==='semantic'&&check.target.id===target.id||target.kind==='restore'&&check.target.kind==='restore'&&check.target.version===target.version);
  if(!check||!sameTarget||check.revision!==snapshot.revision||!check.canPublish||check.breaking&&!review.ack)return null;
  if(target.kind==='restore')return {type:'restore-release',version:target.version,reviewToken:check.reviewToken,acknowledgeBreaking:review.ack};
  if(!review.version.trim()||!review.scope.trim()||!review.changeNote.trim())return null;
  if(target.kind==='semantic'&&snapshot.model.semantics.items.find(s=>s.id===target.id)?.draft?.scope!==review.scope)return null;
  const input={version:review.version,scope:review.scope,changeNote:review.changeNote,reviewToken:check.reviewToken,acknowledgeBreaking:review.ack};
  return target.kind==='semantic'?{type:'publish-semantic',id:target.id,...input}:{type:'publish-model',...input};
}
export function removalCommand(intent:{action:'delete'|'deprecate'|'activate';collection:Exclude<DefinitionCollection,'objects'>|'semantics';id:string}):ModelingCommand{
  if(intent.action!=='delete')return {type:'set-semantic-deprecated',id:intent.id,deprecated:intent.action==='deprecate'};
  return intent.collection==='semantics'?{type:'delete-semantic',id:intent.id}:{type:'delete-definition',collection:intent.collection,id:intent.id};
}
