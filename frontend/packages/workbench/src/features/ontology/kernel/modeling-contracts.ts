import type {OntologyObject} from '../../../contracts/ontology.ts';

/** Editable contract surface shared by object, interface and relation properties. */
export const MODELING_PROPERTY_TYPES = ['string', 'number', 'boolean', 'date', 'enum', 'reference'] as const;
export type ModelingPropertyType = typeof MODELING_PROPERTY_TYPES[number];
const PROPERTY_TYPE_SET = new Set<string>(MODELING_PROPERTY_TYPES);
export const PROPERTY_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/;

export type ModelingProperty = {
 id: string;
 name: string;
 key: string;
 type: string;
 required: boolean;
 origin?: string;
 description: string;
 primaryKey?: boolean;
 enumValues?: string[];
 targetObjectId?: string;
};

export type PropertyFields = {
 name: string;
 key: string;
 type: string;
 required: boolean;
 primaryKey: boolean;
 enumValues: string[];
 targetObjectId: string;
 description: string;
};

export type PreparedProperty = {
 name: string;
 key: string;
 type: string;
 required: boolean;
 description: string;
 primaryKey?: boolean;
 enumValues?: string[];
 targetObjectId?: string;
};

export type PropertyContext = {
 siblings: ModelingProperty[];
 objects: Pick<OntologyObject, 'id' | 'name'>[];
 selfId?: string;
 allowPrimaryKey?: boolean;
};

/** Comma / newline separated enum input -> trimmed, de-duplicated, order-preserving values. */
export function parseEnumValues(input: string | string[]): string[] {
 const parts = Array.isArray(input) ? input : input.split(/[,，\n]/);
 const result: string[] = [];
 const seen = new Set<string>();
 for (const part of parts) {
  if (typeof part !== 'string') continue;
  const value = part.trim();
  if (!value || seen.has(value)) continue;
  seen.add(value);
  result.push(value);
 }
 return result;
}

export function normalizeProperty(raw: unknown): ModelingProperty {
 const value = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
 const id = typeof value.id === 'string' ? value.id : '';
 const enumValues = Array.isArray(value.enumValues) ? parseEnumValues(value.enumValues as string[]) : typeof value.enumValues === 'string' ? parseEnumValues(value.enumValues) : [];
 return {
  id,
  name: typeof value.name === 'string' ? value.name : id,
  key: typeof value.key === 'string' ? value.key : id,
  type: typeof value.type === 'string' ? value.type : 'string',
  required: value.required === true,
  ...(typeof value.origin === 'string' ? {origin: value.origin} : {}),
  description: typeof value.description === 'string' ? value.description : '',
  ...(value.primaryKey === true ? {primaryKey: true} : {}),
  ...(enumValues.length ? {enumValues} : {}),
  ...(typeof value.targetObjectId === 'string' && value.targetObjectId ? {targetObjectId: value.targetObjectId} : {}),
 };
}

export function propertyFieldsOf(property: ModelingProperty): PropertyFields {
 return {
  name: property.name,
  key: property.key,
  type: property.type,
  required: property.required,
  primaryKey: property.primaryKey === true,
  enumValues: property.enumValues ? [...property.enumValues] : [],
  targetObjectId: property.targetObjectId ?? '',
  description: property.description ?? '',
 };
}

/**
 * Normalize a form payload into the persisted shape. Primary-key and constraint fields are stripped
 * when irrelevant, so switching a type cannot leave stale enum/reference metadata behind.
 */
export function prepareProperty(fields: PropertyFields, allowPrimaryKey: boolean): PreparedProperty {
 const primaryKey = allowPrimaryKey && fields.primaryKey === true;
 const required = fields.required === true || primaryKey;
 const type = fields.type.trim();
 return {
  name: fields.name.trim(),
  key: fields.key.trim(),
  type,
  required,
  description: fields.description.trim(),
  ...(primaryKey ? {primaryKey: true} : {}),
  ...(type === 'enum' ? {enumValues: parseEnumValues(fields.enumValues)} : {}),
  ...(type === 'reference' ? {targetObjectId: fields.targetObjectId.trim()} : {}),
 };
}

/** Validate a property before it enters the draft. Keeps names/keys unique within their owner. */
export function validateProperty(property: PreparedProperty, context: PropertyContext): string | undefined {
 if (!property.name) return '请填写属性名称。';
 if (property.name.length > 120) return '属性名称最长 120 个字符。';
 if (!property.key) return '请填写属性 key。';
 if (!PROPERTY_IDENTIFIER.test(property.key)) return '属性 key 须以字母或下划线开头，仅包含字母、数字和下划线，最长 100 个字符。';
 if (!PROPERTY_TYPE_SET.has(property.type)) return '请选择有效的属性类型。';
 const siblings = context.siblings.filter(item => item.id !== context.selfId);
 if (siblings.some(item => item.name.trim() === property.name)) return `该范围内已存在同名属性「${property.name}」。`;
 if (siblings.some(item => item.key === property.key)) return `属性 key「${property.key}」已被占用。`;
 if (property.type === 'enum') {
  if (!property.enumValues || property.enumValues.length === 0) return '枚举类型至少需要一个枚举取值。';
  if (property.enumValues.some(value => value.length > 120)) return '单个枚举取值最长 120 个字符。';
 }
 if (property.type === 'reference') {
  if (!property.targetObjectId) return '引用类型必须选择目标对象类型。';
  if (!context.objects.some(object => object.id === property.targetObjectId)) return '引用目标必须是当前本体中已有的对象类型。';
 }
 if (property.primaryKey && !property.required) return '主键必须同时设为必填。';
 return undefined;
}

/** Rebuild the stored record from an existing property plus prepared fields (id/origin preserved). */
export function storePreparedProperty(existing: {id: string; origin: string}, prepared: PreparedProperty): ModelingProperty & {origin: string} {
 return {
  ...prepared,
  id: existing.id,
  origin: existing.origin,
 };
}

/* ------------------------------------------------------------------ relation role contract */

export const ROLE_UNBOUNDED = Number.MAX_SAFE_INTEGER;

export type ModelingRole = {
 id: string;
 name: string;
 min: number;
 max: number;
 objectTypeIds: string[];
};

export type RelationLike = {
 id: string;
 name?: string;
 from?: unknown;
 to?: unknown;
 cardinality?: unknown;
 roleContract?: unknown;
 properties?: unknown;
};

const relationCardinality = (value: unknown): string => typeof value === 'string' && value ? value : 'n:n';

export function cardinalityBounds(cardinality: string): {from: number; to: number} {
 switch (cardinality) {
  case '1:1': return {from: 1, to: 1};
  case '1:n': return {from: 1, to: ROLE_UNBOUNDED};
  case 'n:1': return {from: ROLE_UNBOUNDED, to: 1};
  default: return {from: ROLE_UNBOUNDED, to: ROLE_UNBOUNDED};
 }
}

export function defaultRolesFor(relation: Pick<RelationLike, 'from' | 'to' | 'cardinality'>): ModelingRole[] {
 const from = typeof relation.from === 'string' ? relation.from : '';
 const to = typeof relation.to === 'string' ? relation.to : '';
 const bounds = cardinalityBounds(relationCardinality(relation.cardinality));
 return [
  {id: 'from', name: 'from', min: 1, max: bounds.from, objectTypeIds: from ? [from] : []},
  {id: 'to', name: 'to', min: 0, max: bounds.to, objectTypeIds: to ? [to] : []},
 ];
}

export function hasStoredRoleContract(relation: RelationLike): boolean {
 const contract = relation.roleContract;
 return !!contract && typeof contract === 'object' && !Array.isArray(contract);
}

export function roleContractRead(relation: RelationLike): {roles: ModelingRole[]; configured: boolean; mismatch: boolean} {
 const stored = hasStoredRoleContract(relation);
 if (!stored) return {roles: defaultRolesFor(relation), configured: false, mismatch: false};
 const contract = relation.roleContract as Record<string, unknown>;
 const matches = contract.from === relation.from && contract.to === relation.to && contract.cardinality === relationCardinality(relation.cardinality);
 const rawRoles = Array.isArray(contract.roles) ? contract.roles : [];
 if (matches && rawRoles.length > 0) {
  const roles = rawRoles.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item)).map((role, index) => ({
   id: typeof role.id === 'string' && role.id ? role.id : `role-${index + 1}`,
   name: typeof role.name === 'string' && role.name ? role.name : typeof role.id === 'string' ? role.id : `role-${index + 1}`,
   min: typeof role.min === 'number' ? role.min : 0,
   max: typeof role.max === 'number' ? role.max : 0,
   objectTypeIds: Array.isArray(role.objectTypeIds) ? role.objectTypeIds.filter((id): id is string => typeof id === 'string') : [],
  }));
  return {roles, configured: true, mismatch: false};
 }
 return {roles: defaultRolesFor(relation), configured: false, mismatch: true};
}

export function roleContractFor(relation: RelationLike, roles: ModelingRole[]): {from: string; to: string; cardinality: string; roles: ModelingRole[]} {
 return {
  from: typeof relation.from === 'string' ? relation.from : '',
  to: typeof relation.to === 'string' ? relation.to : '',
  cardinality: relationCardinality(relation.cardinality),
  roles: roles.map(role => ({...role, name: role.name.trim(), objectTypeIds: [...role.objectTypeIds]})),
 };
}

export function formatRoleMax(max: number): string {
 return max === ROLE_UNBOUNDED ? 'n' : String(max);
}

/** Parse a role bound. Max accepts `n`, `*` or `∞` for unbounded. */
export function parseRoleBound(input: string, allowUnbounded: boolean): number | null {
 const text = String(input).trim().toLowerCase();
 if (allowUnbounded && (text === 'n' || text === '*' || text === '∞' || text === 'unbounded')) return ROLE_UNBOUNDED;
 if (!/^\d+$/.test(text)) return null;
 const value = Number(text);
 return Number.isSafeInteger(value) ? value : null;
}

export function validateRoles(roles: ModelingRole[], objects: Pick<OntologyObject, 'id' | 'name'>[]): string | undefined {
 if (roles.length < 2) return '关系至少需要定义两个角色。';
 const ids = new Set<string>();
 const names = new Set<string>();
 for (const role of roles) {
  if (!role.id || ids.has(role.id)) return '角色标识必须存在且唯一。';
  ids.add(role.id);
  const name = role.name.trim();
  if (!name) return '请填写角色名称。';
  if (name.length > 120) return '角色名称最长 120 个字符。';
  if (names.has(name)) return `角色名称「${name}」重复，请保持唯一。`;
  names.add(name);
  if (!Number.isSafeInteger(role.min) || role.min < 0) return `角色「${name}」的最小基数必须是大于等于 0 的整数。`;
  if (!Number.isSafeInteger(role.max) || role.max < 0) return `角色「${name}」的最大基数必须是大于等于 0 的整数或 n（无上限）。`;
  if (role.min > role.max) return `角色「${name}」的最小基数不能大于最大基数。`;
  if (!Array.isArray(role.objectTypeIds) || role.objectTypeIds.length === 0) return `角色「${name}」至少需要选择一个目标对象类型。`;
  if (new Set(role.objectTypeIds).size !== role.objectTypeIds.length) return `角色「${name}」的目标对象类型不能重复。`;
  for (const id of role.objectTypeIds) {
   if (!objects.some(object => object.id === id)) return `角色「${name}」的目标对象类型必须在当前本体中。`;
  }
 }
 return undefined;
}

/* ------------------------------------------------------------------ action parameters / provider */

export type ModelingParameter = {
 id: string;
 name: string;
 key?: string;
 type: string;
 required: boolean;
 description?: string;
 propertyId?: string;
};

export type ParameterFields = {
 name: string;
 key: string;
 type: string;
 required: boolean;
 description: string;
 propertyId: string;
};

export type PreparedParameter = {
 name: string;
 key?: string;
 type: string;
 required: boolean;
 description?: string;
 propertyId?: string;
};

export function prepareParameter(fields: ParameterFields): PreparedParameter {
 const key = fields.key.trim();
 const description = fields.description.trim();
 const propertyId = fields.propertyId.trim();
 return {
  name: fields.name.trim(),
  type: fields.type,
  required: fields.required === true,
  ...(key ? {key} : {}),
  ...(description ? {description} : {}),
  ...(propertyId ? {propertyId} : {}),
 };
}

/** Normalize legacy action parameters without rewriting records that already carry ids. */
export function normalizeParameters(action: {parameters?: unknown}): ModelingParameter[] {
 const raw = Array.isArray(action.parameters) ? action.parameters : [];
 const used = new Set<string>();
 return raw.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item)).map((item, index) => {
  const rawId = typeof item.id === 'string' && item.id ? item.id : '';
  let id = rawId || `parameter-${index + 1}`;
  while (used.has(id)) id = `${id}-${index + 1}`;
  used.add(id);
  const key = typeof item.key === 'string' && item.key ? item.key : undefined;
  const propertyId = typeof item.propertyId === 'string' && item.propertyId ? item.propertyId : undefined;
  const description = typeof item.description === 'string' ? item.description : undefined;
  return {
   id,
   name: typeof item.name === 'string' && item.name ? item.name : key || id,
   ...(key === undefined ? {} : {key}),
   type: typeof item.type === 'string' ? item.type : 'string',
   required: item.required === true,
   ...(description === undefined ? {} : {description}),
   ...(propertyId === undefined ? {} : {propertyId}),
  };
 });
}

export function parameterFieldsOf(parameter: ModelingParameter): ParameterFields {
 return {
  name: parameter.name,
  key: parameter.key ?? '',
  type: parameter.type,
  required: parameter.required,
  description: parameter.description ?? '',
  propertyId: parameter.propertyId ?? '',
 };
}

export function validateParameter(parameter: PreparedParameter, context: {siblings: ModelingParameter[]; actionObject?: OntologyObject; selfId?: string}): string | undefined {
 if (!parameter.name) return '请填写参数名称。';
 if (parameter.name.length > 120) return '参数名称最长 120 个字符。';
 if (parameter.key !== undefined && parameter.key.length > 200) return '参数 key 最长 200 个字符。';
 if (parameter.description !== undefined && parameter.description.length > 2000) return '参数说明最长 2000 个字符。';
 if (!PROPERTY_TYPE_SET.has(parameter.type)) return '请选择有效的参数类型。';
 const siblings = context.siblings.filter(item => item.id !== context.selfId);
 if (siblings.some(item => item.name.trim() === parameter.name)) return `该动作已存在同名参数「${parameter.name}」。`;
 if (parameter.key !== undefined && siblings.some(item => item.key === parameter.key)) return `参数 key「${parameter.key}」已被占用。`;
 if (parameter.propertyId !== undefined) {
  if (!context.actionObject) return '动作绑定对象不存在，无法绑定参数属性。';
  const bound = actionPropertyCandidates([context.actionObject], context.actionObject.id).find(property => property.id === parameter.propertyId);
  if (!bound) return '绑定的属性必须属于动作当前绑定的对象类型。';
  if (bound.type !== parameter.type) return `绑定属性的类型（${bound.type}）须与参数类型（${parameter.type}）一致。`;
 }
 return undefined;
}

export function actionPropertyCandidates(objects: OntologyObject[], objectId: string): ModelingProperty[] {
 const object = objects.find(item => item.id === objectId);
 return object && Array.isArray(object.properties) ? object.properties.map(normalizeProperty) : [];
}

/** True when an action `provider` declaration is blank: callers should delete the optional field. */
export function isBlankProvider(value: unknown): boolean {
 return typeof value !== 'string' || value.trim() === '';
}
