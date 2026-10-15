import type { OntologyModel } from '../../contracts/ontology.ts';
export interface SemanticOption { value: string; label: string; id: string; version: string; kind: string }
export function semanticOptions(model: OntologyModel, kind?: string): SemanticOption[] {
  return model.semantics.items.filter(item=>item.deprecated!==true).flatMap(item => item.versions.filter(version => !kind || version.snapshot.kind === kind).map(version => ({
    value: `${item.id}@${version.version}`, label: `${String(version.snapshot.name || item.id)} · v${version.version}`,
    id: item.id, version: version.version, kind: String(version.snapshot.kind || '')
  })));
}
