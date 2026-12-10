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

const domainNames: Record<string, string> = {mfg:'制造',ret:'零售',fin:'金融',med:'医疗',log:'物流',eng:'能源',tel:'电信',gov:'政务',edu:'教育',agr:'农业'};

/**
 * ADR 0024: a model id is an object type id. Generated demo types (`ot-mfg-0001`) and domain
 * anchors get a readable label; any other id is shown as-is instead of a generic "本体".
 */
export function objectTypeDisplayName(modelId: string): string {
  const anchor=/^ot-anchor-([a-z]{3})$/.exec(modelId);
  if(anchor)return `${domainNames[anchor[1]!]??anchor[1]} · 领域锚点`;
  const type=/^ot-([a-z]{3})-(\d+)$/.exec(modelId);
  if(type)return `${domainNames[type[1]!]??type[1]} · ${type[2]}`;
  return modelId;
}
