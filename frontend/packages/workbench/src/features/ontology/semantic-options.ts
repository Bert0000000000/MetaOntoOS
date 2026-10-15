import type { OntologyModel } from '../../contracts/ontology.ts';
import { DRAFT_SEMANTIC_VERSION,resolveSemanticDefinition,semanticReferenceLabel } from '../../services/object-publication.ts';
export interface SemanticOption { value: string; label: string; id: string; version: string; kind: string }
export function semanticOptions(model: OntologyModel, kind?: string): SemanticOption[] {
  return model.semantics.items.filter(item=>item.deprecated!==true).flatMap(item => [
    ...(item.draft?[DRAFT_SEMANTIC_VERSION]:[]),...item.versions.map(version=>version.version)
  ].flatMap(version=>{
    const definition=resolveSemanticDefinition(model,item.id,version);
    return definition&&(!kind||definition.kind===kind)?[{value:`${item.id}@${version}`,label:semanticReferenceLabel(model,item.id,version),id:item.id,version,kind:String(definition.kind||'')}]:[];
  }));
}
