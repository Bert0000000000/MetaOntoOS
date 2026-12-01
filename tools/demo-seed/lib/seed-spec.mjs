#!/usr/bin/env node
/**
 * 物料 360 demo seed 的规格与纯函数层。
 *
 * 只读 demo/seed/seed.json 与 demo/seed/manifest.json，不联网、不写业务数据。
 * 这里定义：
 *   - businessKey -> kernel ID 的确定性映射（包内 objectId 绝不当作内核 ID）；
 *   - 7 个工作簿 sheet 到对象属性的绑定列；
 *   - demo-model-1.0 的 workbench 模型模板（对象/关系/动作/流程/绑定/语义/release fixture）；
 *   - workbench 模型 -> 内核 saveModel definition 的投影。
 *
 * 任何需要改模型形状的改动都应先改这里，再由 build-template.mjs / load.mjs 消费。
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, '..', '..', '..');
export const SEED_DIR = join(REPO_ROOT, 'demo', 'seed');
export const SEED_PATH = join(SEED_DIR, 'seed.json');
export const PACK_MANIFEST_PATH = join(SEED_DIR, 'manifest.json');
export const XLSX_NAME = 'demo-物料360-样例数据-20261202.xlsx';
export const XLSX_PATH = join(SEED_DIR, XLSX_NAME);
export const TEMPLATE_PATH = join(SEED_DIR, 'demo-model-1.0.template.json');
export const BUSINESS_KEYS_PATH = join(SEED_DIR, 'business-keys.json');
export const ID_MAP_PATH = join(SEED_DIR, 'id-map.json');

export const WORKSPACE_ID = 'demo-ontology';
export const MODEL_ID = 'demo-ontology';
export const MODEL_VERSION = '1.0';
export const FIXED_PUBLISHED_AT = '2026-12-02T00:00:00+08:00';
export const SOURCE_ID = 'demo-source-物料360';
/** 由本次 v1.1.0 数据包导入得到；datasetId 与 xlsx sha 绑定，重导同一文件不变。 */
export const DEMO_DATASET_ID = '820e3243aa0f223ce10c171ade2d887f6249356c20bf1b86185ff380aaab44ac';
export const SHEET_RANGES = {
  物料: { headerRow: 1, columnStart: 1, columnCount: 9, dataRowCount: 24 },
  库存情况: { headerRow: 1, columnStart: 1, columnCount: 12, dataRowCount: 48 },
  仓库: { headerRow: 1, columnStart: 1, columnCount: 4, dataRowCount: 2 },
  供应商: { headerRow: 1, columnStart: 1, columnCount: 5, dataRowCount: 8 },
  采购订单主体: { headerRow: 1, columnStart: 1, columnCount: 5, dataRowCount: 8 },
  采购订单明细: { headerRow: 1, columnStart: 1, columnCount: 9, dataRowCount: 24 },
  BOM: { headerRow: 1, columnStart: 1, columnCount: 9, dataRowCount: 32 },
};

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
export const sha256Text = (value) => sha256(Buffer.isBuffer(value) ? value : String(value));
export const sha256File = (path) => sha256(readFileSync(path));
export const shortHash = (value, length = 12) => sha256Text(value).slice(0, length);

/** 稳定 JSON：键排序，供 digest 比对与测试复现。 */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
}
export const canonicalDigest = (value) => sha256Text(canonicalJson(value));

export function readSeed(path = SEED_PATH) {
  return JSON.parse(readFileSync(path, 'utf8'));
}
export function readPackManifest(path = PACK_MANIFEST_PATH) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

// ---------------------------------------------------------------------------
// 1. 业务键
// ---------------------------------------------------------------------------

/**
 * 每个对象的业务键，与 seed.json v1.1.0 的 businessKeyConvention 对齐：
 *   - inventory 是 material_code + warehouse_code + batch_no；
 *   - 采购订单行是 purchase_order_id + purchase_line_id；
 *   - BOM 是 bom_version + parent_material_code + child_material_code。
 * `businessKey` 是人工可读键，`canonicalBusinessKey` / `businessKeyHash` 由数据包提供；
 * 内核 ID 只从 `businessKeyHash` 派生，包内 objectId 仅用于溯源。
 */
export const BUSINESS_KEYS = {
  'object-poc-material': {
    kind: 'single',
    label: 'material_code',
    fields: [{ propertyId: 'property-poc-material-code', propertyKey: 'material_code', sourceHeader: '物料编码' }],
  },
  'object-poc-inventory': {
    kind: 'composite',
    label: 'material_code + warehouse_code + batch_no',
    fields: [
      { propertyId: 'property-poc-inv-material', propertyKey: 'material_code', sourceHeader: '物料编码' },
      { propertyId: 'property-poc-inv-warehouse', propertyKey: 'warehouse_code', sourceHeader: '仓库编码' },
      { propertyId: 'property-poc-inv-batch', propertyKey: 'batch_no', sourceHeader: '批次号' },
    ],
  },
  'object-poc-warehouse': {
    kind: 'single',
    label: 'warehouse_code',
    fields: [{ propertyId: 'property-poc-warehouse-code', propertyKey: 'warehouse_code', sourceHeader: '仓库编码' }],
  },
  'object-poc-supplier': {
    kind: 'single',
    label: 'supplier_code',
    fields: [{ propertyId: 'property-poc-supplier-code', propertyKey: 'supplier_code', sourceHeader: '供应商编码' }],
  },
  'object-poc-purchase-order': {
    kind: 'single',
    label: 'purchase_order_id',
    fields: [{ propertyId: 'property-poc-poh-id', propertyKey: 'purchase_order_id', sourceHeader: '采购订单标识' }],
  },
  'object-poc-purchase-order-line': {
    kind: 'composite',
    label: 'purchase_order_id + purchase_line_id',
    fields: [
      { propertyId: 'property-poc-pol-order', propertyKey: 'purchase_order_id', sourceHeader: '采购订单标识' },
      { propertyId: 'property-poc-pol-id', propertyKey: 'purchase_line_id', sourceHeader: '采购明细标识' },
    ],
  },
  'object-poc-bom': {
    kind: 'composite',
    label: 'bom_version + parent_material_code + child_material_code',
    fields: [
      { propertyId: 'property-poc-bom-version', propertyKey: 'bom_version', sourceHeader: 'BOM 版本' },
      { propertyId: 'property-poc-bom-parent', propertyKey: 'parent_material_code', sourceHeader: '父项物料编码' },
      { propertyId: 'property-poc-bom-child', propertyKey: 'child_material_code', sourceHeader: '子项物料编码' },
    ],
  },
};

const SHORT_NAMES = {
  'object-poc-material': 'material',
  'object-poc-inventory': 'inventory',
  'object-poc-warehouse': 'warehouse',
  'object-poc-supplier': 'supplier',
  'object-poc-purchase-order': 'po',
  'object-poc-purchase-order-line': 'pol',
  'object-poc-bom': 'bom',
};

/**
 * kernelId = demo-<short>-<businessKeyHash[0:12]>。
 * 接受 seed 实例行（优先 businessKeyHash）或人工 businessKey 字符串（回退 sha256）。
 */
export const kernelIdFor = (objectTypeId, rowOrBusinessKey) => {
  const hash = rowOrBusinessKey && typeof rowOrBusinessKey === 'object' && rowOrBusinessKey.businessKeyHash
    ? rowOrBusinessKey.businessKeyHash
    : sha256Text(String(rowOrBusinessKey));
  return `demo-${SHORT_NAMES[objectTypeId] ?? 'object'}-${hash.slice(0, 12)}`;
};

/** 从 seed 的 canonicalBusinessKey / businessKeyHash 推导映射、唯一性与样例。 */
export function buildBusinessKeyReport(seed) {
  const convention = seed.businessKeyConvention ?? {};
  const objects = seed.objects.map((object) => {
    const spec = BUSINESS_KEYS[object.objectTypeId];
    if (!spec) throw new Error(`缺少对象 ${object.objectTypeId} 的业务键定义`);
    const rows = seed.instances[object.objectTypeId] ?? [];
    const keys = rows.map((row) => row.canonicalBusinessKey ?? row.businessKey);
    const hashes = rows.map((row) => row.businessKeyHash);
    if (keys.some((key) => typeof key !== 'string' || !key)) throw new Error(`${object.objectTypeId} 缺少 canonicalBusinessKey`);
    if (hashes.some((hash) => typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))) throw new Error(`${object.objectTypeId} 缺少 businessKeyHash`);
    const duplicates = [...new Set(keys.filter((key, index) => keys.indexOf(key) !== index))];
    if (duplicates.length) throw new Error(`${object.objectTypeId} 业务键重复：${duplicates.slice(0, 3).join(',')}`);
    return {
      objectTypeId: object.objectTypeId,
      objectName: object.name,
      objectKey: object.objectTypeKey,
      businessKey: spec,
      canonicalFormat: `${object.objectTypeId}|${spec.fields.map((field) => `${field.propertyKey}=<value>`).join('|')}`,
      conventionFields: convention.definitions?.[object.objectTypeId] ?? spec.fields.map((field) => field.propertyKey),
      kernelIdPattern: `demo-${SHORT_NAMES[object.objectTypeId]}-<businessKeyHash[0:12]>`,
      count: rows.length,
      unique: duplicates.length === 0,
      samples: rows.slice(0, 3).map((row) => ({
        businessKey: row.businessKey,
        canonicalBusinessKey: row.canonicalBusinessKey,
        businessKeyHash: row.businessKeyHash,
        seedObjectId: row.objectId,
        kernelId: kernelIdFor(object.objectTypeId, row),
      })),
    };
  });
  return {
    version: '1.1',
    workspaceId: WORKSPACE_ID,
    modelId: MODEL_ID,
    modelVersion: MODEL_VERSION,
    sourcePack: seed.pack?.packVersion ?? null,
    sourceConvention: convention.format ?? null,
    confirmedByPrism: false,
    confirmationNote: '业务键采用 seed.json v1.1.0 的 canonicalBusinessKey / businessKeyHash（Vector 按规格 §4.9 生成）；Prism 尚未书面确认。',
    rule: 'kernelId = demo-<shortName>-businessKeyHash[0:12]；businessKeyHash 由数据包按 canonicalBusinessKey 的 trim + NFKC + uppercase 规则计算；seedObjectId 只用于溯源。',
    objects,
  };
}

// ---------------------------------------------------------------------------
// 2. 工作簿 sheet 绑定（规格 §4.4；只映射真实存在的列，其余属性留空）
// ---------------------------------------------------------------------------

export const SHEET_SPECS = [
  {
    name: '物料',
    objectTypeId: 'object-poc-material',
    sourceKey: '物料编码',
    columns: [
      ['物料编码', 'property-poc-material-code'],
      ['物料名称', 'property-poc-material-name'],
      ['物料类型', 'property-poc-material-type'],
      ['基本计量单位', 'property-poc-material-base-unit'],
      ['制造提前期(D)', 'property-poc-material-mfg-lead-time'],
      ['采购提前期(D)', 'property-poc-material-pur-lead-time'],
      ['安全库存量', 'property-poc-material-safety-stock'],
      ['最小起订/生产批量', 'property-poc-material-min-order-batch'],
      ['质量等级', 'property-poc-material-quality-grade'],
    ],
  },
  {
    name: '库存情况',
    objectTypeId: 'object-poc-inventory',
    sourceKey: '库存记录标识',
    columns: [
      ['库存记录标识', 'property-poc-inv-id'],
      ['物料编码', 'property-poc-inv-material'],
      ['仓库编码', 'property-poc-inv-warehouse'],
      ['库存总数量', 'property-poc-inv-total'],
      ['冻结量', 'property-poc-inv-frozen'],
      ['已分配量', 'property-poc-inv-allocated'],
      ['在途量', 'property-poc-inv-transit'],
      ['可用库存', 'property-poc-inv-available'],
      ['批次号', 'property-poc-inv-batch'],
      ['批次状态', 'property-poc-inv-batch-status'],
      ['库存时间点', 'property-poc-inv-timepoint'],
      ['最后同步时间', 'property-poc-inv-sync'],
    ],
  },
  {
    name: '仓库',
    objectTypeId: 'object-poc-warehouse',
    sourceKey: '仓库编码',
    columns: [
      ['仓库编码', 'property-poc-warehouse-code'],
      ['启用状态', 'property-poc-warehouse-status'],
      ['是否允许负库存', 'property-poc-warehouse-negative'],
      ['是否启用货位管理', 'property-poc-warehouse-bin-mgmt'],
    ],
  },
  {
    name: '供应商',
    objectTypeId: 'object-poc-supplier',
    sourceKey: '供应商编码',
    columns: [
      ['供应商编码', 'property-poc-supplier-code'],
      ['供应商名称', 'property-poc-supplier-name'],
      ['等级', 'property-poc-supplier-grade'],
      ['交付准时率(%)', 'property-poc-supplier-otd'],
      ['是否战略供应商', 'property-poc-supplier-strategic'],
    ],
  },
  {
    name: '采购订单主体',
    objectTypeId: 'object-poc-purchase-order',
    sourceKey: '采购订单标识',
    columns: [
      ['采购订单标识', 'property-poc-poh-id'],
      ['供应商编码', 'property-poc-poh-supplier'],
      ['采购状态', 'property-poc-poh-status'],
      ['下单日期', 'property-poc-poh-order-date'],
      ['承诺到货日期', 'property-poc-poh-promised'],
    ],
  },
  {
    name: '采购订单明细',
    objectTypeId: 'object-poc-purchase-order-line',
    sourceKey: '采购明细标识',
    columns: [
      ['采购明细标识', 'property-poc-pol-id'],
      ['采购订单标识', 'property-poc-pol-order'],
      ['物料编码', 'property-poc-pol-material'],
      ['订购数量', 'property-poc-pol-ordered'],
      ['已收数量', 'property-poc-pol-received'],
      ['未交数量', 'property-poc-pol-open'],
      ['承诺到货日期', 'property-poc-pol-promised'],
      ['预计到货日期', 'property-poc-pol-expected'],
      ['延误风险标记', 'property-poc-pol-delay'],
    ],
  },
  {
    name: 'BOM',
    objectTypeId: 'object-poc-bom',
    sourceKey: '父项物料编码 + 子项物料编码',
    columns: [
      ['BOM 版本', 'property-poc-bom-version'],
      ['父项物料编码', 'property-poc-bom-parent'],
      ['子项物料编码', 'property-poc-bom-child'],
      ['单台用量', 'property-poc-bom-qty'],
      ['工艺定额', 'property-poc-bom-process-quota'],
      ['制造工时', 'property-poc-bom-hours'],
      ['生效日期', 'property-poc-bom-effective'],
      ['失效日期', 'property-poc-bom-expiry'],
      ['工程变更通知编号', 'property-poc-bom-ecn'],
    ],
  },
];

const SHEET_BY_OBJECT = new Map(SHEET_SPECS.map((sheet) => [sheet.objectTypeId, sheet]));

// ---------------------------------------------------------------------------
// 3. 模型模板
// ---------------------------------------------------------------------------

/** provider 只允许把动作写到 platform 属性；这三个属性按平台口径建模。 */
const PLATFORM_PROPERTIES = new Set([
  'property-poc-inv-available',
  'property-poc-material-safety-stock',
  'property-poc-supplier-grade',
]);

/** 应用 exact-tuple 身份键必须是 required + source；这些属性在 seed 中始终有值。 */
const REQUIRED_PROPERTIES = new Set([
  'property-poc-material-code',
  'property-poc-inv-id',
  'property-poc-warehouse-code',
  'property-poc-supplier-code',
  'property-poc-poh-id',
  'property-poc-pol-id',
]);

const IDENTIFIER_PROPERTY = {
  'object-poc-material': 'property-poc-material-code',
  'object-poc-inventory': 'property-poc-inv-id',
  'object-poc-warehouse': 'property-poc-warehouse-code',
  'object-poc-supplier': 'property-poc-supplier-code',
  'object-poc-purchase-order': 'property-poc-poh-id',
  'object-poc-purchase-order-line': 'property-poc-pol-id',
  'object-poc-bom': '',
};

/** 规格 §4.1 的硬性属性数；模板生成与单测共用。 */
export const PROJECTED_PROPERTY_COUNTS = {
  'object-poc-material': 14,
  'object-poc-inventory': 12,
  'object-poc-warehouse': 5,
  'object-poc-supplier': 5,
  'object-poc-purchase-order': 5,
  'object-poc-purchase-order-line': 9,
  'object-poc-bom': 9,
};

const OBJECT_DESCRIPTION = {
  'object-poc-material': '物料主数据：区分原材料/半成品/成品，承载安全库存与提前期。',
  'object-poc-inventory': '物料在仓库/批次的库存量、冻结、分配、在途与可用量。',
  'object-poc-warehouse': '仓库主数据：启用状态、负库存与货位管理。',
  'object-poc-supplier': '供应商主数据：等级、交付准时率与战略标记。',
  'object-poc-purchase-order': '采购订单头：供应商、状态与承诺到货日期。',
  'object-poc-purchase-order-line': '采购订单行：物料、订购/已收/未交与延误风险。',
  'object-poc-bom': 'BOM 行：父项/子项物料、单台用量与生效区间。',
};

const RELATION_DESCRIPTION = {
  'relation-poc-inventory-material': '库存记录通过物料编码指向物料，是物料 360 的库存入口。',
  'relation-poc-inventory-warehouse': '库存记录通过仓库编码指向仓库，按仓库展开。',
  'relation-poc-purchase-order-supplier': '采购订单通过供应商编码指向供应商。',
  'relation-poc-purchase-order-line-order': '采购订单明细通过采购订单标识归属采购订单。',
  'relation-poc-purchase-order-line-material': '采购订单明细通过物料编码指向物料。',
  'relation-poc-bom-parent-material': 'BOM 行的父项物料编码指向物料。',
  'relation-poc-bom-child-material': 'BOM 行的子项物料编码指向物料。',
};

function workbenchObject(seedObject) {
  const sheet = SHEET_BY_OBJECT.get(seedObject.objectTypeId);
  const mapped = new Map((sheet?.columns ?? []).map(([header, propertyId]) => [propertyId, header]));
  return {
    id: seedObject.objectTypeId,
    name: seedObject.name,
    key: seedObject.objectTypeKey,
    parentId: '',
    description: OBJECT_DESCRIPTION[seedObject.objectTypeId] ?? '',
    identifier: IDENTIFIER_PROPERTY[seedObject.objectTypeId] ?? '',
    lifecycle: ['active', 'inactive'],
    semanticRefs: [],
    properties: seedObject.properties.map((property) => ({
      id: property.propertyId,
      name: property.name,
      key: property.key,
      type: property.kind,
      origin: PLATFORM_PROPERTIES.has(property.propertyId) ? 'platform' : 'source',
      required: REQUIRED_PROPERTIES.has(property.propertyId),
      description: mapped.has(property.propertyId) ? `来源列：${mapped.get(property.propertyId)}` : '演示基线未提供来源列。',
    })),
  };
}

function workbenchRelation(seedRelation) {
  return {
    id: seedRelation.relationId,
    key: seedRelation.relationId,
    name: seedRelation.name,
    from: seedRelation.from,
    to: seedRelation.to,
    direction: 'forward',
    cardinality: seedRelation.cardinality,
    condition: '',
    description: RELATION_DESCRIPTION[seedRelation.relationId] ?? seedRelation.description ?? '',
  };
}

function action(id, name, objectId, parameter) {
  return {
    id,
    name,
    objectId,
    description: '演示动作：只更新一个平台属性，写入走应用提案 + 人工确认 + 内核 putObject。',
    parameters: [parameter],
    precondition: '',
    execution: {
      provider: 'platform-property-update',
      version: 1,
      resourceId: 'application',
      assignments: [{ propertyId: parameter.propertyId, parameter: parameter.name }],
      preconditions: [],
      amount: { kind: 'nonmonetary' },
    },
  };
}

function flow(id, name, objectId, actionId) {
  return {
    id,
    name,
    objectId,
    steps: [
      { id: 'start', name: '发起', kind: 'start', nextIds: ['action'] },
      { id: 'action', name: '人工确认并执行', kind: 'action', actionId, nextIds: ['end'] },
      { id: 'end', name: '结束', kind: 'end', nextIds: [] },
    ],
  };
}

const ACTIONS = [
  action('demo-adjust-inventory', '调整库存可用量', 'object-poc-inventory', {
    name: 'newAvailableQty',
    type: 'number',
    required: true,
    propertyId: 'property-poc-inv-available',
  }),
  action('demo-update-safety-stock', '修改物料安全库存', 'object-poc-material', {
    name: 'newSafetyStockQty',
    type: 'number',
    required: true,
    propertyId: 'property-poc-material-safety-stock',
  }),
  action('demo-change-supplier-grade', '变更供应商等级', 'object-poc-supplier', {
    name: 'newGrade',
    type: 'string',
    required: true,
    propertyId: 'property-poc-supplier-grade',
  }),
];

const FLOWS = [
  flow('demo-inventory-adjust-flow', '库存调整审批', 'object-poc-inventory', 'demo-adjust-inventory'),
  flow('demo-safety-stock-flow', '安全库存变更审批', 'object-poc-material', 'demo-update-safety-stock'),
  flow('demo-supplier-grade-flow', '供应商等级变更审批', 'object-poc-supplier', 'demo-change-supplier-grade'),
];

const IDENTITY_RULES = [
  {
    id: 'demo-identity-inventory',
    objectId: 'object-poc-inventory',
    name: '库存记录唯一键',
    keys: ['property-poc-inv-id'],
    runtime: { kind: 'exact-tuple', version: 1 },
  },
  {
    id: 'demo-identity-material',
    objectId: 'object-poc-material',
    name: '物料编码唯一键',
    keys: ['property-poc-material-code'],
    runtime: { kind: 'exact-tuple', version: 1 },
  },
  {
    id: 'demo-identity-supplier',
    objectId: 'object-poc-supplier',
    name: '供应商编码唯一键',
    keys: ['property-poc-supplier-code'],
    runtime: { kind: 'exact-tuple', version: 1 },
  },
];

const SEMANTICS = [
  {
    id: 'semantic-poc-available-stock',
    versions: [{
      version: '1.0',
      snapshot: { kind: 'metric', name: '可用库存', expression: '总库存 - 冻结 - 已分配 + 在途', unit: '数量' },
    }],
  },
  {
    id: 'semantic-poc-safety-stock',
    versions: [{
      version: '1.0',
      snapshot: { kind: 'metric', name: '安全库存', description: '触发补货预警的库存下限。', unit: '数量' },
    }],
  },
  {
    id: 'semantic-poc-supplier-grade',
    versions: [{
      version: '1.0',
      snapshot: { kind: 'enum', name: '供应商等级', values: ['A', 'B', 'C'] },
    }],
  },
  {
    id: 'semantic-poc-material-type',
    versions: [{
      version: '1.0',
      snapshot: { kind: 'enum', name: '物料类型', values: ['原材料', '半成品', '成品'] },
    }],
  },
];

function assetRef(sheet, xlsxSha, { range = true } = {}) {
  const spec = SHEET_RANGES[sheet];
  return {
    provider: 'local-file',
    dataSetId: DEMO_DATASET_ID,
    sha256: xlsxSha,
    sheet,
    taskId: 'demo-seed',
    fileId: 'demo-seed-xlsx',
    adoptedAt: FIXED_PUBLISHED_AT,
    ...(range && spec ? {
      headerRow: spec.headerRow,
      columnStart: spec.columnStart,
      columnEnd: spec.columnStart + spec.columnCount - 1,
      rowStart: spec.headerRow + 1,
      rowEnd: spec.headerRow + spec.dataRowCount,
    } : {}),
  };
}

function buildSource(xlsxSha) {
  return {
    id: SOURCE_ID,
    name: '物料 360 样例数据（1 工作簿 7 sheet）',
    status: 'available',
    mode: 'file',
    kind: 'file',
    assetRef: assetRef('', xlsxSha, { range: false }),
    note: 'assetRef 指向 /data-api/integration/imports 生成的确定性 dataset（xlsx sha 绑定）；app 读取来源行集时使用。',
    entities: SHEET_SPECS.map((sheet) => ({
      id: sheet.name,
      name: sheet.name,
      keyField: sheet.sourceKey,
      fields: sheet.columns.map(([header]) => header),
      assetRef: assetRef(sheet.name, xlsxSha),
    })),
  };
}

function buildBindings(xlsxSha) {
  return SHEET_SPECS.map((sheet) => ({
    id: `demo-binding-${SHORT_NAMES[sheet.objectTypeId]}`,
    name: `${seedObjectName(sheet.objectTypeId)} ← ${sheet.name}`,
    objectId: sheet.objectTypeId,
    sourceId: SOURCE_ID,
    sourceEntity: sheet.name,
    assetRef: assetRef(sheet.name, xlsxSha),
    // BOM 没有单列唯一键；组合键不是源字段，不能写进 sourceKey（内核会按 UNKNOWN_SOURCE_FIELD 拒绝）。
    ...(sheet.sourceKey.includes(' + ') ? {} : { sourceKey: sheet.sourceKey }),
    mappings: sheet.columns.map(([sourceField, propertyId]) => ({ propertyId, sourceField })),
  }));
}

let seedObjectNames = new Map();
function seedObjectName(objectTypeId) {
  return seedObjectNames.get(objectTypeId) ?? objectTypeId;
}

/** 与前端 objectDraftSnapshot 对齐：只带本对象拥有的定义 + 外部引用标签。 */
export function objectReleaseSnapshot(model, objectId) {
  const owner = model.working.objects.find((object) => object.id === objectId);
  if (!owner) return null;
  const selected = { objects: [structuredClone(owner)] };
  for (const key of ['relations', 'actions', 'flows', 'bindings', 'rules', 'identityRules', 'valueRules', 'measures']) {
    const collection = model.working[key];
    if (!Array.isArray(collection)) continue;
    selected[key] = structuredClone(collection.filter((item) => (key === 'relations' ? item.from === objectId : item.objectId === objectId)));
  }
  const external = new Set();
  const visit = (value) => {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (!value || typeof value !== 'object') return;
    for (const field of ['objectId', 'parentId', 'from', 'to', 'referenceObjectId', 'targetObjectId']) {
      if (typeof value[field] === 'string' && value[field] && value[field] !== objectId) external.add(value[field]);
    }
    Object.values(value).forEach(visit);
  };
  visit(selected);
  selected.references = [...external].sort().map((id) => {
    const object = model.working.objects.find((item) => item.id === id);
    return { id, name: object?.name ?? id, key: object?.key ?? id };
  });
  const sourceIds = new Set((selected.bindings ?? []).map((binding) => binding.sourceId).filter(Boolean));
  selected.sources = (model.sources ?? []).filter((source) => sourceIds.has(source.id)).map((source) => structuredClone(source));
  selected.semantics = { items: [] };
  return selected;
}

export function buildReleases(model) {
  return model.working.objects.map((object) => ({
    objectId: object.id,
    objectName: object.name,
    objectKey: object.key,
    version: MODEL_VERSION,
    publication: 'formal',
    simulated: false,
    publishedAt: FIXED_PUBLISHED_AT,
    publishedBy: 'demo-seed',
    note: '演示基线',
    snapshotVersion: MODEL_VERSION,
    snapshotRevision: 1,
    snapshotDigest: canonicalDigest(objectReleaseSnapshot(model, object.id)),
    snapshot: objectReleaseSnapshot(model, object.id),
  }));
}

export function buildTemplate(seed, packManifest) {
  seedObjectNames = new Map(seed.objects.map((object) => [object.objectTypeId, object.name]));
  const xlsxSha = packManifest.files.find((file) => file.path?.endsWith('.xlsx'))?.sha256;
  if (!xlsxSha) throw new Error('manifest 缺少 xlsx sha256');
  const model = {
    schemaVersion: 2,
    working: {
      objects: seed.objects.map(workbenchObject),
      relations: seed.relations.map(workbenchRelation),
      actions: structuredClone(ACTIONS),
      flows: structuredClone(FLOWS),
      bindings: buildBindings(xlsxSha),
      rules: [],
      identityRules: structuredClone(IDENTITY_RULES),
      valueRules: [],
      measures: [],
    },
    semantics: { items: structuredClone(SEMANTICS) },
    releases: [],
    sources: [buildSource(xlsxSha)],
  };
  model.releases = buildReleases(model);

  return {
    templateVersion: '1.0',
    generatedAt: FIXED_PUBLISHED_AT,
    generatedAtKind: 'fixed-template-timestamp',
    source: {
      spec: 'docs/discussions/2026-12-02-demo-workspace-seed-spec.md',
      architecture: 'docs/discussions/2026-12-02-demo-stack-architecture.md',
      seed: 'demo/seed/seed.json',
      packManifest: 'demo/seed/manifest.json',
      packSha256: packManifest.files.find((file) => file.path === 'seed.json')?.sha256 ?? null,
      xlsxSha256: packManifest.files.find((file) => file.path === XLSX_NAME)?.sha256 ?? null,
    },
    seed: {
      seeded: true,
      releaseMode: 'fixture',
      workspaceId: WORKSPACE_ID,
      modelId: MODEL_ID,
      version: MODEL_VERSION,
      objectCount: seed.counts.objectTypes,
      relationCount: seed.counts.relationTypes,
      instanceCounts: seed.counts.instancesByObject,
      relationInstanceCount: seed.counts.relationshipInstances,
    },
    model,
    applications: [
      {
        id: 'demo-app-inventory',
        name: '演示·库存调整审批',
        description: '库存可用量调整：发起 → 人工确认 → 执行 → 读回。',
        modelId: MODEL_ID,
        modelVersion: MODEL_VERSION,
        objectId: 'object-poc-inventory',
        objectVersion: MODEL_VERSION,
        actionId: 'demo-adjust-inventory',
        flowId: 'demo-inventory-adjust-flow',
        forms: [{ id: 'inventory-form', name: '库存调整', fields: [{ propertyId: 'property-poc-inv-available', label: '可用库存', required: true }] }],
        tasks: [{ id: 'inventory-task', name: '库存调整确认', formId: 'inventory-form' }],
      },
      {
        id: 'demo-app-material',
        name: '演示·物料安全库存变更',
        description: '物料安全库存调整：发起 → 人工确认 → 执行 → 读回。',
        modelId: MODEL_ID,
        modelVersion: MODEL_VERSION,
        objectId: 'object-poc-material',
        objectVersion: MODEL_VERSION,
        actionId: 'demo-update-safety-stock',
        flowId: 'demo-safety-stock-flow',
        forms: [{ id: 'material-form', name: '安全库存变更', fields: [{ propertyId: 'property-poc-material-safety-stock', label: '安全库存量', required: true }] }],
        tasks: [{ id: 'material-task', name: '安全库存确认', formId: 'material-form' }],
      },
      {
        id: 'demo-app-supplier',
        name: '演示·供应商等级变更',
        description: '供应商等级调整：发起 → 人工确认 → 执行 → 读回。',
        modelId: MODEL_ID,
        modelVersion: MODEL_VERSION,
        objectId: 'object-poc-supplier',
        objectVersion: MODEL_VERSION,
        actionId: 'demo-change-supplier-grade',
        flowId: 'demo-supplier-grade-flow',
        forms: [{ id: 'supplier-form', name: '供应商等级', fields: [{ propertyId: 'property-poc-supplier-grade', label: '等级', required: true }] }],
        tasks: [{ id: 'supplier-task', name: '供应商等级确认', formId: 'supplier-form' }],
      },
    ],
    services: [
      {
        key: 'material',
        name: '演示·物料主数据',
        definition: {
          source: { id: MODEL_ID, kind: 'semantic', typeId: 'object-poc-material', modelVersion: MODEL_VERSION },
          columns: ['objectId', 'revision', 'property-poc-material-code', 'property-poc-material-name', 'property-poc-material-type', 'property-poc-material-base-unit', 'property-poc-material-mfg-lead-time', 'property-poc-material-pur-lead-time', 'property-poc-material-safety-stock', 'property-poc-material-quality-grade'],
          filters: [],
          maxRows: 100,
          description: '演示：物料主数据只读服务；无 SQL、无直连 Cypher。',
        },
      },
      {
        key: 'inventory',
        name: '演示·库存健康',
        definition: {
          source: { id: MODEL_ID, kind: 'semantic', typeId: 'object-poc-inventory', modelVersion: MODEL_VERSION },
          columns: ['objectId', 'revision', 'property-poc-inv-material', 'property-poc-inv-warehouse', 'property-poc-inv-batch', 'property-poc-inv-total', 'property-poc-inv-frozen', 'property-poc-inv-allocated', 'property-poc-inv-transit', 'property-poc-inv-available', 'property-poc-inv-batch-status', 'property-poc-inv-timepoint'],
          filters: [],
          maxRows: 100,
          description: '演示：可用库存口径只读服务。',
        },
      },
      {
        key: 'supplier',
        name: '演示·供应商评分',
        definition: {
          source: { id: MODEL_ID, kind: 'semantic', typeId: 'object-poc-supplier', modelVersion: MODEL_VERSION },
          columns: ['objectId', 'revision', 'property-poc-supplier-code', 'property-poc-supplier-name', 'property-poc-supplier-grade', 'property-poc-supplier-otd', 'property-poc-supplier-strategic'],
          filters: [],
          maxRows: 100,
          description: '演示：供应商绩效只读服务。',
        },
      },
    ],
    knowledge: [
      { title: '物料主数据管理办法', assetName: 'KB-物料主数据管理办法.md' },
      { title: '库存健康与缺料预警口径', assetName: 'KB-库存健康口径.md' },
      { title: '供应商准入与采购合规管理办法', assetName: 'KB-供应商准入与采购合规.md' },
    ],
    identities: [
      { id: 'demo-admin', email: 'demo.admin@metaontoos.demo', label: '客户平台负责人' },
      { id: 'demo-planner', email: 'demo.planner@metaontoos.demo', label: '计划员' },
      { id: 'demo-warehouse', email: 'demo.warehouse@metaontoos.demo', label: '仓库主管' },
      { id: 'demo-buyer', email: 'demo.buyer@metaontoos.demo', label: '采购专员' },
      { id: 'demo-viewer', email: 'demo.viewer@metaontoos.demo', label: '客户访客' },
    ],
    policy: {
      id: 'demo-policy-application',
      mode: 'manual',
      maxAmount: 0,
      resourceId: 'application',
      validMinutes: 30,
      confirmGroupId: 'demo-operations',
    },
  };
}

// ---------------------------------------------------------------------------
// 4. workbench -> kernel definition（与前端 projectWorkbenchModel 一致）
// ---------------------------------------------------------------------------

const UNBOUNDED = Number.MAX_SAFE_INTEGER;
function bounds(cardinality) {
  switch (cardinality) {
    case '1:1': return { from: 1, to: 1 };
    case '1:n': return { from: 1, to: UNBOUNDED };
    case 'n:1': return { from: UNBOUNDED, to: 1 };
    case 'n:n': return { from: UNBOUNDED, to: UNBOUNDED };
    default: throw new Error(`不支持的基数：${cardinality}`);
  }
}

export function projectModel(model, { modelId = MODEL_ID, version = MODEL_VERSION } = {}) {
  const objectTypes = model.working.objects.map((object) => ({
    id: object.id,
    properties: object.properties.map((property) => ({
      id: property.id,
      kind: property.type,
      required: property.required === true,
      ...(property.name === undefined ? {} : { name: property.name }),
      ...(property.key === undefined ? {} : { key: property.key }),
      ...(property.origin === undefined ? {} : { origin: property.origin }),
      ...(property.description === undefined ? {} : { description: property.description }),
    })),
    ...(object.name === undefined ? {} : { name: object.name }),
    ...(object.key === undefined ? {} : { key: object.key }),
    ...(object.parentId === undefined ? {} : { parentId: object.parentId }),
    ...(object.description === undefined ? {} : { description: object.description }),
  }));
  const relationTypes = model.working.relations.map((relation) => {
    const { from: fromBound, to: toBound } = bounds(relation.cardinality ?? 'n:n');
    return {
      id: relation.id,
      roles: [
        { id: 'from', objectTypeIds: [relation.from], min: 1, max: fromBound },
        { id: 'to', objectTypeIds: [relation.to], min: 0, max: toBound },
      ],
      ...(relation.name === undefined ? {} : { name: relation.name }),
      from: relation.from,
      to: relation.to,
      cardinality: relation.cardinality,
      ...(relation.direction === undefined ? {} : { direction: relation.direction }),
      ...(relation.condition === undefined ? {} : { condition: relation.condition }),
      ...(relation.description === undefined ? {} : { description: relation.description }),
    };
  });
  const definition = {
    modelId,
    version,
    objectTypes,
    relationTypes,
    sections: {
      source: structuredClone(model),
      releases: structuredClone(model.releases ?? []),
      snapshot: { revision: 1, updatedAt: FIXED_PUBLISHED_AT },
    },
  };
  return definition;
}

/** seedObjectId -> kernelObjectId 的确定性映射（Vector README §“与入库脚本的衔接”要求）。 */
export function buildIdMap(seed) {
  const entries = [];
  for (const object of seed.objects) {
    for (const row of seed.instances[object.objectTypeId]) {
      entries.push({
        objectTypeId: object.objectTypeId,
        objectName: object.name,
        seedObjectId: row.objectId,
        businessKey: row.businessKey,
        canonicalBusinessKey: row.canonicalBusinessKey,
        businessKeyHash: row.businessKeyHash,
        kernelObjectId: kernelIdFor(object.objectTypeId, row),
      });
    }
  }
  const index = Object.fromEntries(entries.map((entry) => [entry.seedObjectId, entry.kernelObjectId]));
  const byObject = Object.fromEntries(seed.objects.map((object) => [
    object.objectTypeId,
    entries.filter((entry) => entry.objectTypeId === object.objectTypeId).length,
  ]));
  return {
    version: '1.0',
    generatedAt: FIXED_PUBLISHED_AT,
    generatedAtKind: 'fixed-template-timestamp',
    workspaceId: WORKSPACE_ID,
    modelId: MODEL_ID,
    modelVersion: MODEL_VERSION,
    rule: 'kernelObjectId = demo-<shortName>-businessKeyHash[0:12]',
    count: entries.length,
    countsByObject: byObject,
    index,
    entries,
  };
}

/** 供 load.mjs 与单测复用的计划计数。 */
export function seedPlan(seed) {
  const objectCounts = Object.fromEntries(Object.entries(seed.counts.instancesByObject));
  return {
    objectTypes: seed.counts.objectTypes,
    relationTypes: seed.counts.relationTypes,
    instances: seed.counts.instances,
    objectCounts,
    relationships: seed.counts.relationshipInstances,
    relationCounts: seed.counts.relationshipInstancesByRelation,
    kernelIds: Object.fromEntries(seed.objects.map((object) => [
      object.objectTypeId,
      seed.instances[object.objectTypeId].map((row) => kernelIdFor(object.objectTypeId, row)),
    ])),
  };
}
