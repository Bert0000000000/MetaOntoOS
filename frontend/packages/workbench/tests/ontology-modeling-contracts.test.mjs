import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ROLE_UNBOUNDED,
  actionPropertyCandidates,
  cardinalityBounds,
  defaultRolesFor,
  formatRoleMax,
  hasStoredRoleContract,
  isBlankProvider,
  normalizeParameters,
  normalizeProperty,
  parameterFieldsOf,
  parseEnumValues,
  parseRoleBound,
  prepareParameter,
  prepareProperty,
  propertyFieldsOf,
  roleContractFor,
  roleContractRead,
  storePreparedProperty,
  validateParameter,
  validateProperty,
  validateRoles,
} from '../src/features/ontology/kernel/modeling-contracts.ts';

const fields = overrides => ({name: '客户等级', key: 'customerLevel', type: 'enum', required: false, primaryKey: false, enumValues: [], targetObjectId: '', description: '', ...overrides});
const objects = [{id: 'obj-customer', name: '客户', properties: [{id: 'prop-level', name: '客户等级', key: 'customerLevel', type: 'enum', required: false}]}, {id: 'obj-ticket', name: '工单'}];

test('property key remains an identifier string while primaryKey is an independent required business flag', () => {
  const prepared = prepareProperty(fields({key: 'customerNo', type: 'string', required: false, primaryKey: true}), true);
  assert.equal(prepared.key, 'customerNo');
  assert.equal(prepared.primaryKey, true);
  assert.equal(prepared.required, true, 'selecting primary key implies required');
  const stored = storePreparedProperty({id: 'p-1', origin: 'source'}, prepared);
  assert.deepEqual(stored, {id: 'p-1', origin: 'source', name: '客户等级', key: 'customerNo', type: 'string', required: true, description: '', primaryKey: true});
  assert.equal(normalizeProperty(stored).primaryKey, true);
  // Interface and relation scopes cannot mint object primary keys.
  const scoped = prepareProperty(fields({primaryKey: true, required: true}), false);
  assert.equal('primaryKey' in scoped, false);
});

test('enum values are trimmed, de-duplicated and non-enum/reference constraints never leak into stored fields', () => {
  assert.deepEqual(parseEnumValues(' 待处理, 处理中，待处理\n 已完成,  '), ['待处理', '处理中', '已完成']);
  const enumProperty = prepareProperty(fields({enumValues: ['A', 'B', 'A', ' '], targetObjectId: 'obj-customer'}), true);
  assert.deepEqual(enumProperty.enumValues, ['A', 'B']);
  assert.equal('targetObjectId' in enumProperty, false, 'switching to enum strips stale reference target');
  const reference = prepareProperty(fields({type: 'reference', targetObjectId: 'obj-customer', enumValues: ['A']}), true);
  assert.equal(reference.targetObjectId, 'obj-customer');
  assert.equal('enumValues' in reference, false, 'switching to reference strips stale enum values');
  const plain = prepareProperty(fields({type: 'string', enumValues: ['A'], targetObjectId: 'obj-customer'}), true);
  assert.equal('enumValues' in plain, false);
  assert.equal('targetObjectId' in plain, false);
  assert.deepEqual(propertyFieldsOf(normalizeProperty({id: 'p', key: 'k', type: 'string'})), {name: 'p', key: 'k', type: 'string', required: false, primaryKey: false, enumValues: [], targetObjectId: '', description: ''});
});

test('property validation rejects missing enum values, stale reference targets and duplicate name/key within the same scope', () => {
  const enumMissing = prepareProperty(fields({enumValues: ['  ']}), true);
  assert.match(validateProperty(enumMissing, {siblings: [], objects}) ?? '', /至少需要一个枚举取值/);
  const badReference = prepareProperty(fields({type: 'reference', targetObjectId: 'obj-removed'}), true);
  assert.match(validateProperty(badReference, {siblings: [], objects}) ?? '', /已有的对象类型/);
  const validReference = prepareProperty(fields({name: '所属客户', key: 'ownerCustomer', type: 'reference', targetObjectId: 'obj-customer'}), true);
  assert.equal(validateProperty(validReference, {siblings: [], objects}), undefined);
  const duplicateKey = prepareProperty(fields({name: '级别', key: 'customerLevel', type: 'string'}), true);
  assert.match(validateProperty(duplicateKey, {siblings: [normalizeProperty({id: 'p1', name: '客户等级', key: 'customerLevel'})], objects}) ?? '', /已被占用/);
  assert.equal(validateProperty(duplicateKey, {siblings: [normalizeProperty({id: 'p1', name: '客户等级', key: 'customerLevel'})], objects, selfId: 'p1'}), undefined, 'editing a property does not conflict with itself');
  assert.match(validateProperty(prepareProperty(fields({key: '1bad', type: 'string'}), true), {siblings: [], objects}) ?? '', /字母或下划线开头/);
});

test('role contract binds stored roles to relation endpoints/cardinality and detects stale contracts', () => {
  assert.deepEqual(cardinalityBounds('1:1'), {from: 1, to: 1});
  assert.deepEqual(cardinalityBounds('1:n'), {from: 1, to: ROLE_UNBOUNDED});
  assert.deepEqual(cardinalityBounds('n:1'), {from: ROLE_UNBOUNDED, to: 1});
  assert.equal(parseRoleBound('n', true), ROLE_UNBOUNDED);
  assert.equal(parseRoleBound('n', false), null);
  assert.equal(parseRoleBound('2', false), 2);
  assert.equal(formatRoleMax(ROLE_UNBOUNDED), 'n');
  const relation = {id: 'r1', name: '负责', from: 'obj-customer', to: 'obj-ticket', cardinality: '1:n'};
  const defaults = defaultRolesFor(relation);
  assert.deepEqual(defaults, [
    {id: 'from', name: 'from', min: 1, max: 1, objectTypeIds: ['obj-customer']},
    {id: 'to', name: 'to', min: 0, max: ROLE_UNBOUNDED, objectTypeIds: ['obj-ticket']},
  ]);
  assert.equal(hasStoredRoleContract(relation), false);
  assert.deepEqual(roleContractRead(relation), {roles: defaults, configured: false, mismatch: false});

  const roles = [
    {id: 'r-owner', name: ' 负责人 ', min: 1, max: 2, objectTypeIds: ['obj-customer']},
    {id: 'r-handler', name: '处理人', min: 0, max: ROLE_UNBOUNDED, objectTypeIds: ['obj-ticket']},
  ];
  assert.equal(validateRoles(roles, objects), undefined);
  const contract = roleContractFor(relation, roles);
  assert.deepEqual(contract, {from: 'obj-customer', to: 'obj-ticket', cardinality: '1:n', roles: [
    {id: 'r-owner', name: '负责人', min: 1, max: 2, objectTypeIds: ['obj-customer']},
    {id: 'r-handler', name: '处理人', min: 0, max: ROLE_UNBOUNDED, objectTypeIds: ['obj-ticket']},
  ]});
  assert.deepEqual(roleContractRead({...relation, roleContract: contract}), {roles: contract.roles, configured: true, mismatch: false});
  // Equality is by value: cloning the contract keeps it configured (no JSON identity requirement).
  assert.equal(roleContractRead({...relation, roleContract: JSON.parse(JSON.stringify(contract))}).configured, true);
  assert.deepEqual(roleContractRead({...relation, cardinality: 'n:n', roleContract: contract}), {roles: defaultRolesFor({...relation, cardinality: 'n:n'}), configured: false, mismatch: true}, 'changing cardinality makes the stored contract stale');
  assert.equal(roleContractRead({...relation, from: 'obj-ticket', roleContract: contract}).mismatch, true);
  assert.equal(validateRoles([roles[0], {...roles[1], name: '负责人'}], objects), '角色名称「负责人」重复，请保持唯一。');
  assert.match(validateRoles([roles[0], {...roles[1], min: 3, max: 2}], objects) ?? '', /不能大于最大基数/);
  assert.match(validateRoles([roles[0], {...roles[1], objectTypeIds: ['obj-ghost']}], objects) ?? '', /当前本体中/);
  assert.match(validateRoles([roles[0], {...roles[1], name: ' '}], objects) ?? '', /请填写角色名称/);
});

test('stored property ownership is never overwritten by runtime fields copied from an interface property', () => {
  const interfaceProperty = {id: 'iface-prop', name: '评审状态', key: 'reviewState', type: 'string', required: true, description: '', origin: 'interface'};
  const inherited = storePreparedProperty({id: 'p-owner', origin: 'interface:iface-review'}, interfaceProperty);
  assert.equal(inherited.id, 'p-owner');
  assert.equal(inherited.origin, 'interface:iface-review', 'the inherited copy belongs to the implementing interface, not to the template interface');
  assert.equal(inherited.name, '评审状态');
  assert.equal(interfaceProperty.origin, 'interface', 'helper is pure and leaves the source untouched');
});

test('action parameters use formal fields, preserve legacy ids, and only bind properties of the current action object', () => {
  assert.equal(isBlankProvider('  '), true);
  assert.equal(isBlankProvider(undefined), true);
  assert.equal(isBlankProvider('internal'), false);
  const normalized = normalizeParameters({parameters: [{name: '原因'}, {id: 'p-1', name: '时长', key: 'minutes', type: 'number', required: true, propertyId: 'prop-level'}, {id: 'p-1', name: '重复 ID'}]});
  assert.deepEqual(normalized, [
    {id: 'parameter-1', name: '原因', type: 'string', required: false},
    {id: 'p-1', name: '时长', key: 'minutes', type: 'number', required: true, propertyId: 'prop-level'},
    {id: 'p-1-3', name: '重复 ID', type: 'string', required: false},
  ]);
  const prepared = prepareParameter({name: ' 客户等级 ', key: ' level ', type: 'enum', required: true, description: ' 来自工单 ', propertyId: 'prop-level'});
  assert.deepEqual(prepared, {name: '客户等级', key: 'level', type: 'enum', required: true, description: '来自工单', propertyId: 'prop-level'});
  assert.deepEqual(parameterFieldsOf(normalized[1]), {name: '时长', key: 'minutes', type: 'number', required: true, description: '', propertyId: 'prop-level'});
  assert.equal(validateParameter(prepared, {siblings: normalized, actionObject: objects[0]}), undefined);
  assert.match(validateParameter(prepared, {siblings: normalized, actionObject: objects[1]}) ?? '', /必须属于动作当前绑定的对象类型/);
  assert.match(validateParameter({...prepared, type: 'string'}, {siblings: normalized, actionObject: objects[0]}) ?? '', /类型（enum）须与参数类型（string）一致/);
  assert.match(validateParameter({...prepared, key: 'k'.repeat(201)}, {siblings: normalized, actionObject: objects[0]}) ?? '', /key 最长 200/);
  assert.match(validateParameter({...prepared, name: '原因'}, {siblings: normalized, actionObject: objects[0]}) ?? '', /同名参数/);
  assert.equal(validateParameter(prepared, {siblings: normalized, actionObject: objects[0], selfId: 'p-1'}), undefined);
  assert.deepEqual(actionPropertyCandidates(objects, 'obj-customer').map(property => property.key), ['customerLevel']);
  assert.deepEqual(actionPropertyCandidates(objects, 'missing'), []);
  // When action.objectId switches, only parameters bound to properties outside the new object are stale.
  const nextCandidates = actionPropertyCandidates(objects, 'obj-ticket');
  assert.deepEqual(normalized.filter(parameter => parameter.propertyId && !nextCandidates.some(property => property.id === parameter.propertyId)).map(parameter => parameter.id), ['p-1']);
});
