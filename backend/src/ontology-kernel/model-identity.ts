import type {ModelDefinition} from './contracts.ts';

/**
 * Reserved model-id namespace for platform ontology containers (本体容器). A container owns its
 * own `ontology-*` model id and may declare several object types (independent ids such as
 * `obj-*`), relation types and actions under it. The prefix is the explicit, persisted marker:
 * membership depends only on the model id, so a one-object container draft and the multi-object
 * definition it is expanded into have the same identity across saves and publications.
 */
export const ONTOLOGY_CONTAINER_PREFIX='ontology-';

export function isOntologyContainerModelId(modelId:unknown):boolean {
 return typeof modelId==='string'&&modelId.startsWith(ONTOLOGY_CONTAINER_PREFIX)&&modelId.length>ONTOLOGY_CONTAINER_PREFIX.length;
}

/**
 * ADR 0024 canonical single-type model identity: `modelId` is the id of the sole object type.
 * Ontology containers are a separate kind of versioned model and are never canonical type models,
 * even while a container has exactly one object type or declares a type with the container id.
 * Legacy library models (id not among their object type ids) are not canonical either.
 */
export function isCanonicalTypeModel(definition:ModelDefinition|undefined|null):boolean {
 return !!definition&&!isOntologyContainerModelId(definition.modelId)&&Array.isArray(definition.objectTypes)&&definition.objectTypes.length===1&&definition.objectTypes[0]?.id===definition.modelId;
}
