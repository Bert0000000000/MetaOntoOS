/**
 * Palantir's Ontology is the whole artifact that stores Ontology resources (object types, link
 * types, action types, interfaces, shared properties, type groups). A workspace maps 1:1 to one
 * ontology, so the platform must show the ontology identity separately from the object-type list.
 * Unregistered ids keep their real id instead of a generic label.
 */
const ontologyNames: Record<string, string> = {
  'local-ontology': '企业本体库',
  'demo-ontology': '演示本体库',
};

export function ontologyDisplayName(modelId: string | undefined): string {
  if (!modelId) return '当前本体';
  return ontologyNames[modelId] ?? modelId;
}
