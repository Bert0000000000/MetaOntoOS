#!/usr/bin/env node
/**
 * 物料 360 seed 数据包校验器。
 *
 * 校验项：
 *   1. 两次独立生成（内存）xlsx / seed.json / manifest.json 的 sha256 完全一致；
 *   2. 磁盘文件与最新生成结果逐字节一致（防止手改或陈旧文件）；
 *   3. 真实解析 xlsx（ZIP/OOXML），7 个 sheet 名、表头、每个单元格与生成模型一致；
 *   4. 146 实例 / 216 关系实例及分类型计数、对象/关系定义与内核字段对齐；
 *   5. 关系端点存在且类型正确、join key 与端点业务键一致；
 *   6. 可用库存公式、仓库集合、采购未交公式、BOM 父子引用；
 *   7. manifest 的 sha256/计数/seeded 标记/workspace 守卫；无秘密字段。
 *
 * 只读：不写数据库、不调 API、不修改 demo/seed 文件。
 *
 * 用法：
 *   node tools/demo-seed/verify.mjs
 *   node tools/demo-seed/verify.mjs --dir demo/seed --json
 * 退出码：0 全过；1 有失败。
 */

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildPack,
  GENERATOR_VERSION,
  MANIFEST_NAME,
  OBJECTS,
  PACK_GENERATED_AT,
  RELATIONS,
  SEED_NAME,
  SOURCE_SPEC_VERSION,
  XLSX_NAME,
} from './generate.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..');

const EXPECTED_OBJECT_COUNTS = {
  'object-poc-material': 24,
  'object-poc-inventory': 48,
  'object-poc-warehouse': 2,
  'object-poc-supplier': 8,
  'object-poc-purchase-order': 8,
  'object-poc-purchase-order-line': 24,
  'object-poc-bom': 32,
};

const EXPECTED_RELATION_COUNTS = {
  'relation-poc-inventory-material': 48,
  'relation-poc-inventory-warehouse': 48,
  'relation-poc-purchase-order-supplier': 8,
  'relation-poc-purchase-order-line-order': 24,
  'relation-poc-purchase-order-line-material': 24,
  'relation-poc-bom-parent-material': 32,
  'relation-poc-bom-child-material': 32,
};

const EXPECTED_PROPERTY_COUNTS = {
  'object-poc-material': 14,
  'object-poc-inventory': 12,
  'object-poc-warehouse': 5,
  'object-poc-supplier': 5,
  'object-poc-purchase-order': 5,
  'object-poc-purchase-order-line': 9,
  'object-poc-bom': 9,
};

// 规格 v1.1.1 §4.9；verify 独立重算，不复用生成器结果。
const EXPECTED_BUSINESS_KEY_PARTS = {
  'object-poc-material': [['material_code', 'property-poc-material-code']],
  'object-poc-inventory': [
    ['material_code', 'property-poc-inv-material'],
    ['warehouse_code', 'property-poc-inv-warehouse'],
    ['batch_no', 'property-poc-inv-batch'],
  ],
  'object-poc-warehouse': [['warehouse_code', 'property-poc-warehouse-code']],
  'object-poc-supplier': [['supplier_code', 'property-poc-supplier-code']],
  'object-poc-purchase-order': [['purchase_order_id', 'property-poc-poh-id']],
  'object-poc-purchase-order-line': [
    ['purchase_order_id', 'property-poc-pol-order'],
    ['purchase_line_id', 'property-poc-pol-id'],
  ],
  'object-poc-bom': [
    ['bom_version', 'property-poc-bom-version'],
    ['parent_material_code', 'property-poc-bom-parent'],
    ['child_material_code', 'property-poc-bom-child'],
  ],
};

function normalizeKeyValue(value) {
  return String(value ?? '').trim().normalize('NFKC').toUpperCase();
}

function expectedCanonicalBusinessKey(objectTypeId, values) {
  const spec = EXPECTED_BUSINESS_KEY_PARTS[objectTypeId];
  if (!spec) throw new Error(`缺少 businessKey 定义：${objectTypeId}`);
  const suffix = spec.map(([name, propertyId]) => {
    const normalized = normalizeKeyValue(values[propertyId]);
    if (!normalized) throw new Error(`${objectTypeId} 缺少 businessKey 属性 ${propertyId}`);
    return `${name}=${encodeURIComponent(normalized)}`;
  }).join('|');
  return `${objectTypeId}|${suffix}`;
}

const checks = [];
function check(id, ok, detail) {
  checks.push({ id, ok: Boolean(ok), detail: String(detail ?? '') });
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

// ---------------------------------------------------------------------------
// ZIP (store-only) 读取
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xEDB88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let value = 0xFFFFFFFF;
  for (const byte of buffer) value = CRC_TABLE[(value ^ byte) & 0xFF] ^ (value >>> 8);
  return (value ^ 0xFFFFFFFF) >>> 0;
}

function readZip(buffer) {
  let eocd = -1;
  for (let index = buffer.length - 22; index >= 0; index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054B50) {
      eocd = index;
      break;
    }
  }
  if (eocd < 0) throw new Error('ZIP 缺少 EOCD');

  const entryCount = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  const entries = new Map();

  for (let index = 0; index < entryCount; index += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014B50) throw new Error(`中央目录签名错误 @${offset}`);
    const method = buffer.readUInt16LE(offset + 10);
    const expectedCrc = buffer.readUInt32LE(offset + 16);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');

    if (buffer.readUInt32LE(localOffset) !== 0x04034B50) throw new Error(`本地头签名错误：${name}`);
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const data = buffer.subarray(dataStart, dataStart + compressedSize);

    if (method !== 0) throw new Error(`不支持的压缩方式 ${method}：${name}`);
    if (crc32(data) !== expectedCrc) throw new Error(`CRC 校验失败：${name}`);

    entries.set(name, data);
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function unescapeXml(value) {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

function columnIndex(letters) {
  let index = 0;
  for (const character of letters) index = index * 26 + (character.charCodeAt(0) - 64);
  return index - 1;
}

function parseSheet(xml) {
  const rows = [];
  const rowPattern = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch;
  while ((rowMatch = rowPattern.exec(xml)) !== null) {
    const cells = [];
    const cellPattern = /<c r="([A-Z]+)\d+"([^>]*)>([\s\S]*?)<\/c>/g;
    let cellMatch;
    while ((cellMatch = cellPattern.exec(rowMatch[1])) !== null) {
      const [, letters, attributes, inner] = cellMatch;
      let value;
      if (attributes.includes('t="inlineStr"')) {
        const textMatch = inner.match(/<t[^>]*>([\s\S]*?)<\/t>/);
        value = unescapeXml(textMatch ? textMatch[1] : '');
      } else {
        const numberMatch = inner.match(/<v>([\s\S]*?)<\/v>/);
        value = numberMatch ? Number(numberMatch[1]) : null;
      }
      cells[columnIndex(letters)] = value;
    }
    rows.push(cells);
  }
  return rows;
}

function parseSheetNames(workbookXml) {
  const names = [];
  const pattern = /<sheet name="([^"]+)"/g;
  let match;
  while ((match = pattern.exec(workbookXml)) !== null) names.push(unescapeXml(match[1]));
  return names;
}

function cellEqual(expected, actual) {
  if (expected === null || expected === undefined) return actual === null || actual === undefined || actual === '';
  if (typeof expected === 'number') return Number(actual) === expected;
  return String(actual ?? '') === String(expected);
}

// ---------------------------------------------------------------------------
// 主校验
// ---------------------------------------------------------------------------

function validateModel(data) {
  check('model.objects.count', OBJECTS.length === 7, `objects=${OBJECTS.length}`);
  check('model.relations.count', RELATIONS.length === 7, `relations=${RELATIONS.length}`);

  for (const object of OBJECTS) {
    const expected = EXPECTED_PROPERTY_COUNTS[object.objectTypeId];
    check(
      `model.properties.${object.objectTypeId}`,
      object.propertyCount === expected && object.properties.length === expected,
      `expected=${expected} actual=${object.properties.length}`,
    );
    const ids = new Set(object.properties.map((property) => property.propertyId));
    check(`model.properties.unique.${object.objectTypeId}`, ids.size === object.properties.length, `unique=${ids.size}`);
  }

  const relationIds = new Set(RELATIONS.map((relation) => relation.relationId));
  check('model.relations.unique', relationIds.size === 7, `unique=${relationIds.size}`);

  const relationById = new Map(RELATIONS.map((relation) => [relation.relationId, relation]));
  for (const [relationId, relation] of relationById) {
    check(
      `model.relation.types.${relationId}`,
      Boolean(data.relations.find((item) => item.relationId === relationId && item.from === relation.from && item.to === relation.to)),
      `${relation.from} -> ${relation.to}`,
    );
  }
}

function validateInstances(data) {
  const allObjectIds = new Set();
  let total = 0;

  for (const [objectTypeId, instances] of Object.entries(data.instances)) {
    const expected = EXPECTED_OBJECT_COUNTS[objectTypeId];
    check(`instances.count.${objectTypeId}`, instances.length === expected, `expected=${expected} actual=${instances.length}`);
    total += instances.length;

    const objectIds = new Set();
    const businessKeys = new Set();
    const canonicalKeys = new Set();
    const keySpec = EXPECTED_BUSINESS_KEY_PARTS[objectTypeId];
    let keyFailures = 0;
    let firstKeyFailure = '';
    for (const instance of instances) {
      check(`instances.id.${objectTypeId}.${instance.businessKey}`, typeof instance.objectId === 'string' && instance.objectId.length > 0, instance.objectId);
      objectIds.add(instance.objectId);
      businessKeys.add(instance.businessKey);

      let canonicalOk = true;
      try {
        const expectedCanonical = expectedCanonicalBusinessKey(objectTypeId, instance.values);
        const parts = instance.businessKeyParts;
        const partsOk = Array.isArray(parts)
          && parts.length === keySpec.length
          && parts.every((part, index) => part.name === keySpec[index][0]
            && part.value === normalizeKeyValue(instance.values[keySpec[index][1]]));
        const hashOk = instance.businessKeyHash === sha256(Buffer.from(expectedCanonical, 'utf8'));
        canonicalOk = instance.canonicalBusinessKey === expectedCanonical && partsOk && hashOk;
      } catch {
        canonicalOk = false;
      }
      if (!canonicalOk) {
        keyFailures += 1;
        if (!firstKeyFailure) firstKeyFailure = instance.businessKey;
      }
      canonicalKeys.add(instance.canonicalBusinessKey);

      if (allObjectIds.has(instance.objectId)) {
        check(`instances.id.global.${instance.objectId}`, false, 'objectId 全局重复');
      }
      allObjectIds.add(instance.objectId);
    }
    check(`instances.objectId.unique.${objectTypeId}`, objectIds.size === instances.length, `unique=${objectIds.size}`);
    check(`instances.businessKey.unique.${objectTypeId}`, businessKeys.size === instances.length, `unique=${businessKeys.size}`);
    check(`instances.canonical.unique.${objectTypeId}`, canonicalKeys.size === instances.length, `unique=${canonicalKeys.size}`);
    check(`instances.canonical.${objectTypeId}`, keyFailures === 0, keyFailures === 0 ? `businessKey/hash ok (${instances.length})` : `${keyFailures} failures; first=${firstKeyFailure}`);
  }

  check('instances.total', total === 146, `expected=146 actual=${total}`);
  check('counts.instances', data.counts.instances === 146, `expected=146 actual=${data.counts.instances}`);
  for (const [objectTypeId, expected] of Object.entries(EXPECTED_OBJECT_COUNTS)) {
    check(`counts.instances.${objectTypeId}`, data.counts.instancesByObject[objectTypeId] === expected, `expected=${expected} actual=${data.counts.instancesByObject[objectTypeId]}`);
  }
}

function validateInventories(data) {
  const materials = data.instances['object-poc-material'];
  const warehouses = data.instances['object-poc-warehouse'];
  const inventories = data.instances['object-poc-inventory'];

  const materialCodes = new Set(materials.map((item) => item.values['property-poc-material-code']));
  const warehouseCodes = new Set(warehouses.map((item) => item.values['property-poc-warehouse-code']));
  check('inventory.warehouses', warehouseCodes.size === 2 && warehouseCodes.has('WH-SH-01') && warehouseCodes.has('WH-SZ-01'), [...warehouseCodes].join(','));

  const safetyByCode = new Map(materials.map((item) => [
    item.values['property-poc-material-code'],
    item.values['property-poc-material-safety-stock'],
  ]));

  let formulaFailures = 0;
  const combos = new Set();
  for (const instance of inventories) {
    const values = instance.values;
    const total = values['property-poc-inv-total'];
    const frozen = values['property-poc-inv-frozen'];
    const allocated = values['property-poc-inv-allocated'];
    const transit = values['property-poc-inv-transit'];
    const available = values['property-poc-inv-available'];
    if (total - frozen - allocated + transit !== available) formulaFailures += 1;
    if (!materialCodes.has(values['property-poc-inv-material'])) {
      check(`inventory.material.${instance.businessKey}`, false, `未知物料 ${values['property-poc-inv-material']}`);
    }
    if (!warehouseCodes.has(values['property-poc-inv-warehouse'])) {
      check(`inventory.warehouse.${instance.businessKey}`, false, `未知仓库 ${values['property-poc-inv-warehouse']}`);
    }
    combos.add(`${values['property-poc-inv-material']}|${values['property-poc-inv-warehouse']}`);
  }

  check('inventory.available.formula', formulaFailures === 0, `failures=${formulaFailures}`);
  check('inventory.combos.unique', combos.size === 48, `combos=${combos.size}`);
  check('inventory.materials.covered', materialCodes.size === 24, `materials=${materialCodes.size}`);
  check(
    'inventory.gap.hero',
    inventories.find((item) => item.businessKey === 'INV-0003')?.values['property-poc-inv-available'] === 20
      && inventories.find((item) => item.businessKey === 'INV-0004')?.values['property-poc-inv-available'] === 10,
    'INV-0003=20 / INV-0004=10',
  );
  check(
    'inventory.gap.below-safety',
    Boolean(safetyByCode.get('MAT-3001') === 40 && safetyByCode.get('MAT-3002') === 25),
    'MAT-3001=40 / MAT-3002=25',
  );
}

function validateHero(data) {
  const materials = new Map(data.instances['object-poc-material'].map((item) => [item.businessKey, item.values]));
  const suppliers = new Map(data.instances['object-poc-supplier'].map((item) => [item.businessKey, item.values]));
  const orders = new Map(data.instances['object-poc-purchase-order'].map((item) => [item.businessKey, item.values]));

  const materialCases = [
    ['MAT-1001', '6061 铝合金棒', '原材料', 'KG', 30, 500, 100, 'A'],
    ['MAT-1002', '304 不锈钢板', '原材料', 'KG', 25, 300, 100, 'A'],
    ['MAT-1003', '丁腈密封圈', '原材料', 'PC', 15, 1000, 500, 'B'],
    ['MAT-1004', '深沟球轴承 6205', '原材料', 'PC', 20, 600, 200, 'A'],
    ['MAT-1005', '伺服电机', '原材料', 'PC', 45, 80, 20, 'A'],
    ['MAT-2001', '电机壳体', '半成品', 'PC', 0, 60, 30, 'A'],
    ['MAT-2002', '精密齿轮轴', '半成品', 'PC', 0, 40, 20, 'A'],
    ['MAT-3001', '伺服电机总成', '成品', 'PC', 0, 40, 10, 'A'],
    ['MAT-3002', '减速器总成', '成品', 'PC', 0, 25, 8, 'A'],
  ];
  for (const [code, name, type, unit, purLead, safety, minBatch, grade] of materialCases) {
    const values = materials.get(code);
    check(
      `hero.material.${code}`,
      Boolean(values)
        && values['property-poc-material-name'] === name
        && values['property-poc-material-type'] === type
        && values['property-poc-material-base-unit'] === unit
        && values['property-poc-material-pur-lead-time'] === purLead
        && values['property-poc-material-safety-stock'] === safety
        && values['property-poc-material-min-order-batch'] === minBatch
        && values['property-poc-material-quality-grade'] === grade,
      values ? `${values['property-poc-material-name']} / safety=${values['property-poc-material-safety-stock']}` : 'missing',
    );
  }

  check('hero.supplier.count', suppliers.size === 8, `suppliers=${suppliers.size}`);
  for (const [code, name, grade, otd, strategic] of [
    ['SUP-001', '华擎精密机械', 'A', 98.5, '是'],
    ['SUP-002', '恒力金属材料', 'B', 92, '否'],
    ['SUP-003', '东辰密封科技', 'A', 96.8, '是'],
    ['SUP-004', '精工轴承', 'A', 97.2, '是'],
    ['SUP-005', '蓝海线束', 'B', 90.5, '否'],
    ['SUP-006', '瑞达紧固件', 'C', 85, '否'],
    ['SUP-007', '鸿运电机', 'B', 93.6, '否'],
    ['SUP-008', '博世控制器', 'A', 99, '是'],
  ]) {
    const values = suppliers.get(code);
    check(
      `hero.supplier.${code}`,
      Boolean(values)
        && values['property-poc-supplier-name'] === name
        && values['property-poc-supplier-grade'] === grade
        && values['property-poc-supplier-otd'] === otd
        && values['property-poc-supplier-strategic'] === strategic,
      values ? `${values['property-poc-supplier-name']} / ${values['property-poc-supplier-grade']}` : 'missing',
    );
  }

  check('hero.purchaseOrder.count', orders.size === 8, `orders=${orders.size}`);
  for (const [id, supplier, status, orderDate, promised] of [
    ['PO-2026-1201', 'SUP-001', '部分到货', '2026-11-28', '2026-12-05'],
    ['PO-2026-1202', 'SUP-002', '部分到货', '2026-11-27', '2026-12-03'],
    ['PO-2026-1203', 'SUP-003', '已下达', '2026-11-29', '2026-12-06'],
    ['PO-2026-1204', 'SUP-004', '已到货', '2026-11-20', '2026-11-30'],
    ['PO-2026-1205', 'SUP-005', '已下达', '2026-11-30', '2026-12-08'],
    ['PO-2026-1206', 'SUP-006', '部分到货', '2026-11-26', '2026-12-02'],
    ['PO-2026-1207', 'SUP-007', '已下达', '2026-12-01', '2026-12-09'],
    ['PO-2026-1208', 'SUP-008', '已下达', '2026-12-01', '2026-12-10'],
  ]) {
    const values = orders.get(id);
    check(
      `hero.purchaseOrder.${id}`,
      Boolean(values)
        && values['property-poc-poh-supplier'] === supplier
        && values['property-poc-poh-status'] === status
        && values['property-poc-poh-order-date'] === orderDate
        && values['property-poc-poh-promised'] === promised,
      values ? `${values['property-poc-poh-supplier']} / ${values['property-poc-poh-status']}` : 'missing',
    );
  }
}

function validatePurchaseLines(data) {
  const lines = data.instances['object-poc-purchase-order-line'];
  const orders = data.instances['object-poc-purchase-order'];
  const materials = data.instances['object-poc-material'];
  const orderIds = new Set(orders.map((item) => item.businessKey));
  const materialCodes = new Set(materials.map((item) => item.values['property-poc-material-code']));

  check('purchaseLine.count', lines.length === 24, `lines=${lines.length}`);
  for (const order of orders) {
    const count = lines.filter((item) => item.values['property-poc-pol-order'] === order.businessKey).length;
    check(`purchaseLine.perOrder.${order.businessKey}`, count === 3, `lines=${count}`);
  }

  let formulaFailures = 0;
  for (const line of lines) {
    const values = line.values;
    if (values['property-poc-pol-ordered'] - values['property-poc-pol-received'] !== values['property-poc-pol-open']) {
      formulaFailures += 1;
    }
    if (!orderIds.has(values['property-poc-pol-order'])) {
      check(`purchaseLine.order.${line.businessKey}`, false, `未知订单 ${values['property-poc-pol-order']}`);
    }
    if (!materialCodes.has(values['property-poc-pol-material'])) {
      check(`purchaseLine.material.${line.businessKey}`, false, `未知物料 ${values['property-poc-pol-material']}`);
    }
  }
  check('purchaseLine.open.formula', formulaFailures === 0, `failures=${formulaFailures}`);
  check(
    'purchaseLine.hero.firstLine',
    lines.find((item) => item.businessKey === 'POL-2026-1201-01')?.values['property-poc-pol-open'] === 300,
    'POL-2026-1201-01 open=300',
  );
}

function validateBom(data) {
  const boms = data.instances['object-poc-bom'];
  const materials = data.instances['object-poc-material'];
  const materialByCode = new Map(materials.map((item) => [item.businessKey, item.values]));
  const pairs = new Set();

  check('bom.count', boms.length === 32, `bom=${boms.length}`);
  for (const bom of boms) {
    const values = bom.values;
    const parent = materialByCode.get(values['property-poc-bom-parent']);
    const child = materialByCode.get(values['property-poc-bom-child']);
    check(`bom.parent.${bom.businessKey}`, Boolean(parent), values['property-poc-bom-parent']);
    check(`bom.child.${bom.businessKey}`, Boolean(child), values['property-poc-bom-child']);
    if (parent) check(`bom.parent.finished.${bom.businessKey}`, parent['property-poc-material-type'] === '成品', parent['property-poc-material-type']);
    pairs.add(`${values['property-poc-bom-parent']}|${values['property-poc-bom-child']}`);
  }
  check('bom.pairs.unique', pairs.size === 32, `unique=${pairs.size}`);
  for (const parent of ['MAT-3001', 'MAT-3002', 'MAT-3003', 'MAT-3004', 'MAT-3005', 'MAT-3006', 'MAT-3007', 'MAT-3008']) {
    const count = boms.filter((item) => item.values['property-poc-bom-parent'] === parent).length;
    check(`bom.perFinished.${parent}`, count === 4, `components=${count}`);
  }
}

function validateRelations(data) {
  const relationById = new Map(RELATIONS.map((relation) => [relation.relationId, relation]));
  const index = new Map();
  for (const [objectTypeId, instances] of Object.entries(data.instances)) {
    for (const instance of instances) index.set(`${objectTypeId}|${instance.objectId}`, instance.businessKey);
  }

  check('relationship.total', data.relationshipInstances.length === 216, `expected=216 actual=${data.relationshipInstances.length}`);
  check('counts.relationships', data.counts.relationshipInstances === 216, `expected=216 actual=${data.counts.relationshipInstances}`);

  let endpointFailures = 0;
  let joinKeyFailures = 0;
  const byRelation = new Map();

  for (const instance of data.relationshipInstances) {
    byRelation.set(instance.relationId, (byRelation.get(instance.relationId) ?? 0) + 1);
    const relation = relationById.get(instance.relationId);
    if (!relation) {
      endpointFailures += 1;
      continue;
    }
    if (instance.from.objectTypeId !== relation.from || instance.to.objectTypeId !== relation.to) {
      endpointFailures += 1;
      continue;
    }
    const fromKey = index.get(`${instance.from.objectTypeId}|${instance.from.objectId}`);
    const toKey = index.get(`${instance.to.objectTypeId}|${instance.to.objectId}`);
    if (fromKey === undefined || toKey === undefined) {
      endpointFailures += 1;
      continue;
    }
    if (fromKey !== instance.from.businessKey || toKey !== instance.to.businessKey) {
      endpointFailures += 1;
      continue;
    }
    if (instance.joinKey.value !== instance.to.businessKey) joinKeyFailures += 1;
  }

  check('relationship.endpoints', endpointFailures === 0, `failures=${endpointFailures}`);
  check('relationship.joinKeys', joinKeyFailures === 0, `failures=${joinKeyFailures}`);

  for (const [relationId, expected] of Object.entries(EXPECTED_RELATION_COUNTS)) {
    check(`relationship.count.${relationId}`, byRelation.get(relationId) === expected, `expected=${expected} actual=${byRelation.get(relationId) ?? 0}`);
    check(`counts.relationships.${relationId}`, data.counts.relationshipInstancesByRelation[relationId] === expected, `expected=${expected} actual=${data.counts.relationshipInstancesByRelation[relationId] ?? 0}`);
  }
}

function validateSpecCorrections(data) {
  const byId = new Map(data.specCorrections.map((item) => [item.id, item]));
  check('spec.C1.present', byId.has('C1') && String(byId.get('C1').implementedValue).includes('WH-SH-01'), byId.get('C1')?.implementedValue);
  check('spec.C2.present', byId.has('C2') && String(byId.get('C2').implementedValue).includes('部分到货'), byId.get('C2')?.implementedValue);

  const inventory = new Map(data.instances['object-poc-inventory'].map((item) => [item.values['property-poc-inv-id'], item.values]));
  const inv3 = inventory.get('INV-0003');
  const inv4 = inventory.get('INV-0004');
  check(
    'spec.C1.inventory-warehouse',
    inv3?.['property-poc-inv-warehouse'] === 'WH-SH-01' && inv4?.['property-poc-inv-warehouse'] === 'WH-SH-01',
    `INV-0003=${inv3?.['property-poc-inv-warehouse']} / INV-0004=${inv4?.['property-poc-inv-warehouse']}`,
  );
  const operationalData = JSON.stringify({ instances: data.instances, relationshipInstances: data.relationshipInstances });
  check('spec.C1.no-wh-sh-02', !operationalData.includes('WH-SH-02'), '实例与关系数据中无 WH-SH-02');

  const po1201 = data.instances['object-poc-purchase-order'].find((item) => item.values['property-poc-poh-id'] === 'PO-2026-1201');
  check('spec.C2.po-status', po1201?.values['property-poc-poh-status'] === '部分到货', po1201?.values['property-poc-poh-status']);
  check('spec.C2.manifest', data.specCorrections.some((item) => item.id === 'C2'), 'manifest.specCorrections 含 C2');
}

function validatePackMeta(data, manifest, dir, files) {
  check('meta.workspace', data.pack.workspaceId === 'demo-ontology', data.pack.workspaceId);
  check('meta.model', data.pack.modelId === 'demo-ontology' && data.pack.modelVersion === '1.0', `${data.pack.modelId}@${data.pack.modelVersion}`);
  check('meta.seeded', data.pack.seeded === true && manifest.pack.seeded === true, `seeded=${manifest.pack.seeded}`);
  check('meta.generatedAt', manifest.generatedAt === PACK_GENERATED_AT, manifest.generatedAt);
  check('meta.generatorVersion', manifest.generator.version === GENERATOR_VERSION, manifest.generator.version);
  check('meta.specVersion', data.pack.sourceSpecVersion === SOURCE_SPEC_VERSION && manifest.pack.sourceSpecVersion === SOURCE_SPEC_VERSION, `${data.pack.sourceSpecVersion} / ${manifest.pack.sourceSpecVersion}`);
  check('meta.packVersion', data.pack.packVersion === '1.1.0' && manifest.pack.packVersion === '1.1.0', `${data.pack.packVersion} / ${manifest.pack.packVersion}`);
  check('meta.businessKeyConvention', data.businessKeyConvention?.specSection === '§4.9' && data.businessKeyConvention?.canonicalField === 'canonicalBusinessKey', data.businessKeyConvention?.canonicalField);
  check('meta.specCorrection.c1', data.specCorrections.some((item) => item.id === 'C1' && String(item.implementedValue).includes('WH-SH-01')), 'C1 仓库编码修正已记录');
  check('meta.specCorrection.c2', data.specCorrections.some((item) => item.id === 'C2' && String(item.implementedValue).includes('部分到货')), 'C2 PO-2026-1201 状态已记录');
  check('manifest.specCorrections', Boolean(manifest.specCorrections?.some((item) => item.id === 'C1'))
    && Boolean(manifest.specCorrections?.some((item) => item.id === 'C2')), 'manifest 含 C1/C2');

  const xlsx = files.get(XLSX_NAME);
  const seed = files.get(SEED_NAME);
  const manifestFile = files.get(MANIFEST_NAME);
  check('files.xlsx.present', Boolean(xlsx), XLSX_NAME);
  check('files.seed.present', Boolean(seed), SEED_NAME);
  check('files.manifest.present', Boolean(manifestFile), MANIFEST_NAME);

  const manifestHashXlsx = manifest.files.find((file) => file.path === XLSX_NAME)?.sha256;
  const manifestHashSeed = manifest.files.find((file) => file.path === SEED_NAME)?.sha256;
  check('manifest.sha256.xlsx', Boolean(xlsx) && manifestHashXlsx === sha256(xlsx), `${manifestHashXlsx} vs ${xlsx ? sha256(xlsx) : 'missing'}`);
  check('manifest.sha256.seed', Boolean(seed) && manifestHashSeed === sha256(seed), `${manifestHashSeed} vs ${seed ? sha256(seed) : 'missing'}`);
  check('manifest.disk', Boolean(manifestFile) && JSON.stringify(manifest, null, 2) === manifestFile.toString('utf8').trimEnd(), `dir=${dir}`);

  // 秘密字段扫描（键名）
  const forbidden = /^(password|passwd|token|secret|api[_-]?key|private[_-]?key)$/i;
  let secretKeys = 0;
  const walk = (value) => {
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      if (forbidden.test(key)) secretKeys += 1;
      walk(child);
    }
  };
  walk(data);
  walk(manifest);
  check('security.no-secret-keys', secretKeys === 0, `secretKeys=${secretKeys}`);
}

async function main() {
  const args = process.argv.slice(2);
  const dirIndex = args.indexOf('--dir');
  const dir = dirIndex >= 0 ? resolve(process.cwd(), args[dirIndex + 1]) : join(REPO_ROOT, 'demo', 'seed');
  const asJson = args.includes('--json');

  const packA = buildPack();
  const packB = buildPack();
  const filesA = new Map(packA.files.map((file) => [file.name, file.data]));
  const filesB = new Map(packB.files.map((file) => [file.name, file.data]));

  let deterministic = true;
  for (const name of [XLSX_NAME, SEED_NAME, MANIFEST_NAME]) {
    const a = sha256(filesA.get(name));
    const b = sha256(filesB.get(name));
    if (a !== b) deterministic = false;
    check(`determinism.${name}`, a === b, `${a} vs ${b}`);
  }

  const files = new Map();
  for (const name of [XLSX_NAME, SEED_NAME, MANIFEST_NAME]) {
    let buffer;
    try {
      buffer = await readFile(join(dir, name));
    } catch {
      check(`disk.${name}`, false, `缺失：${join(dir, name)}`);
      continue;
    }
    files.set(name, buffer);
    check(`disk.${name}`, buffer.equals(filesA.get(name)), `disk=${sha256(buffer)} generated=${sha256(filesA.get(name))}`);
  }

  check('determinism.build', deterministic, '两次独立生成 sha256 一致');

  const data = packA.data;
  const manifest = packA.manifest;

  validateModel(data);
  validateInstances(data);
  validateInventories(data);
  validateHero(data);
  validatePurchaseLines(data);
  validateBom(data);
  validateRelations(data);
  validateSpecCorrections(data);
  validatePackMeta(data, manifest, dir, files);

  // 真实 xlsx 解析并与生成模型逐单元格比对
  if (files.has(XLSX_NAME)) {
    try {
      const zip = readZip(files.get(XLSX_NAME));
      const workbookXml = zip.get('xl/workbook.xml')?.toString('utf8') ?? '';
      const sheetNames = parseSheetNames(workbookXml);
      const expectedNames = packA.sheets.map((sheet) => sheet.name);
      check('xlsx.sheets', JSON.stringify(sheetNames) === JSON.stringify(expectedNames), sheetNames.join(','));
      check('xlsx.sheetCount', sheetNames.length === 7, `sheets=${sheetNames.length}`);

      packA.sheets.forEach((sheet, index) => {
        const xml = zip.get(`xl/worksheets/sheet${index + 1}.xml`)?.toString('utf8') ?? '';
        const parsed = parseSheet(xml);
        const nameOk = sheetNames[index] === sheet.name;
        const rowCountOk = parsed.length === sheet.rows.length;
        let cellFailures = 0;
        let firstFailure = '';
        for (let rowIndex = 0; rowIndex < Math.min(parsed.length, sheet.rows.length); rowIndex += 1) {
          const expectedRow = sheet.rows[rowIndex];
          const actualRow = parsed[rowIndex];
          for (let column = 0; column < Math.max(expectedRow.length, actualRow.length); column += 1) {
            if (!cellEqual(expectedRow[column], actualRow[column])) {
              cellFailures += 1;
              if (!firstFailure) firstFailure = `r${rowIndex + 1}c${column + 1} expected=${expectedRow[column]} actual=${actualRow[column]}`;
            }
          }
        }
        check(`xlsx.${sheet.name}.name`, nameOk, sheet.name);
        check(`xlsx.${sheet.name}.rows`, rowCountOk, `expected=${sheet.rows.length} actual=${parsed.length}`);
        check(`xlsx.${sheet.name}.cells`, cellFailures === 0, cellFailures === 0 ? `${sheet.rows.length - 1} data rows` : `${cellFailures} failures; ${firstFailure}`);
      });
    } catch (error) {
      check('xlsx.parse', false, `${error?.message ?? error}`);
    }
  }

  const failed = checks.filter((item) => !item.ok);
  const summary = {
    dir,
    checks: checks.length,
    passed: checks.length - failed.length,
    failed: failed.length,
    xlsxSha256: files.has(XLSX_NAME) ? sha256(files.get(XLSX_NAME)) : null,
    seedSha256: files.has(SEED_NAME) ? sha256(files.get(SEED_NAME)) : null,
    manifestSha256: files.has(MANIFEST_NAME) ? sha256(files.get(MANIFEST_NAME)) : null,
    counts: data.counts,
  };

  if (asJson) {
    process.stdout.write(`${JSON.stringify({ summary, checks }, null, 2)}\n`);
  } else {
    const verbose = args.includes('--verbose');
    const printable = verbose ? checks : failed;
    if (printable.length === 0) process.stdout.write(`PASS  全部校验通过（--verbose 查看 ${checks.length} 项明细）\n`);
    for (const item of printable) process.stdout.write(`${item.ok ? 'PASS' : 'FAIL'}  ${item.id}  ${item.detail}\n`);
    process.stdout.write(`\n${JSON.stringify(summary, null, 2)}\n`);
  }

  process.exitCode = failed.length === 0 ? 0 : 1;
}

main().catch((error) => {
  process.stderr.write(`verify failed: ${error?.stack ?? error}\n`);
  process.exitCode = 1;
});
