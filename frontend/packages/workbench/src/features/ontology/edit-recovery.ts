import type { OntologyObject, OntologyProperty, OntologySnapshot } from '../../contracts/ontology.ts';
import { rebaseModelingEdit } from './modeling-recovery.ts';

export type OntologyEdit =
  | { kind: 'object'; value: OntologyObject; isNew: boolean; revision: number; base?: OntologyObject }
  | { kind: 'property'; ownerId: string; value: OntologyProperty; isNew: boolean; revision: number; base?: OntologyProperty };
export interface RecoveryDifference { key: string; label: string; latest: string; mine: string; conflict: boolean }
export interface EditRecovery { edit: OntologyEdit; latest: OntologySnapshot; differences: RecoveryDifference[]; missing: boolean }

const objectFields = [
  ['name', '对象名称'], ['key', '对象编码'], ['parentId', '父对象'], ['description', '业务说明'],
  ['identifier', '业务标识说明'], ['lifecycle', '生命周期状态'], ['semanticRefs', '关联语义'], ['example', '业务示例'],
] as const;
const propertyFields = [
  ['name', '属性名称'], ['key', '属性编码'], ['type', '数据类型'], ['origin', '属性来源'], ['required', '必填'],
  ['description', '业务说明'], ['example', '业务示例'], ['expression', '计算表达式'],
] as const;
const propertyPins = [
  [['semanticId', '关联语义'], ['semanticIdVersion', '关联语义版本']],
  [['unitSemanticId', '单位语义'], ['unitSemanticIdVersion', '单位语义版本']],
  [['enumSemanticId', '枚举语义'], ['enumSemanticIdVersion', '枚举语义版本']],
] as const;
type EditableField = readonly [string, string];

const copy = <T,>(value: T): T => structuredClone(value);

// Editable values are strings, booleans and JSON arrays. Compare object keys
// independently of their insertion order so restored semantic refs stay unchanged.
function equal(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length
      && left.every((item, index) => equal(item, right[index]));
  }
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  const a = left as Record<string, unknown>, b = right as Record<string, unknown>;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every(key => Object.hasOwn(b, key) && equal(a[key], b[key]));
}

// Return plain text; the host should render it as text rather than HTML.
function text(value: unknown): string {
  if (value === undefined) return '未设置';
  if (value === null) return '空值';
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? '是' : '否';
  try { return JSON.stringify(value) ?? String(value); }
  catch { return '无法显示的值'; }
}

function mergeDefinition<T extends Record<string, unknown>>(
  mine: T, base: T | undefined, saved: T, fields: readonly EditableField[],
  atomicGroups: readonly (readonly EditableField[])[] = [],
): { value: T; differences: RecoveryDifference[] } {
  const value = copy(saved), differences: RecoveryDifference[] = [];
  const groups = [...fields.map(field => [field]), ...atomicGroups];
  for (const group of groups) {
    const changed = !base || group.some(([key]) => !equal(mine[key], base[key]));
    const differs = group.some(([key]) => !equal(mine[key], saved[key]));
    const conflict = !!base && changed && group.some(([key]) => !equal(saved[key], base[key]));
    // A semantic ID and version represent one selected pin. Restore and review
    // the entire pair, including an unchanged member, to avoid fabricating a pin.
    for (const [key, label] of group) {
      if(key==='semanticRefs'&&base&&Array.isArray(base[key])&&Array.isArray(mine[key])&&Array.isArray(saved[key])){
        const pins=rebaseModelingEdit(base[key],mine[key],saved[key]);
        value[key as keyof T]=pins.value as T[keyof T];
        if(differs)differences.push({key,label,latest:text(saved[key]),mine:text(pins.value),conflict:pins.conflicts.length>0});
        continue;
      }
      if (changed) {
        if (Object.hasOwn(mine, key)) value[key as keyof T] = copy(mine[key as keyof T]);
        else delete value[key];
      }
      if (differs) differences.push({ key, label, latest: text(saved[key]), mine: text(mine[key]), conflict });
    }
  }
  return { value, differences };
}

/** Prepare a preview only. The host must review it explicitly before adopting edit. */
export function previewEditRecovery(edit: OntologyEdit, latest: OntologySnapshot): EditRecovery {
  const recovered = copy(edit);
  recovered.revision = latest.revision;
  if (edit.isNew) return { edit: recovered, latest, differences: [], missing: false };
  if (edit.kind === 'object') {
    const saved = latest.model.working.objects.find(item => item.id === edit.value.id);
    if (!saved) return { edit: recovered, latest, differences: [], missing: true };
    const merged = mergeDefinition(edit.value, edit.base, saved, objectFields);
    return { edit: { ...edit, value: merged.value, base: copy(saved), revision: latest.revision },
      latest, differences: merged.differences, missing: false };
  }
  const saved = latest.model.working.objects.find(item => item.id === edit.ownerId)
    ?.properties.find(item => item.id === edit.value.id);
  if (!saved) return { edit: recovered, latest, differences: [], missing: true };
  const merged = mergeDefinition(edit.value, edit.base, saved, propertyFields, propertyPins);
  return { edit: { ...edit, value: merged.value, base: copy(saved), revision: latest.revision },
    latest, differences: merged.differences, missing: false };
}
