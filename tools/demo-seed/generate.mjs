#!/usr/bin/env node
/**
 * 物料 360 演示 seed 数据包生成器（确定性、零依赖、不写数据库、不调 API）。
 *
 * 依据：docs/discussions/2026-12-02-demo-workspace-seed-spec.md §4
 * 字段：与本地 active 模型（local-ontology · snapshot-5）的 7 个对象/属性 ID 对齐。
 *
 * 用法：
 *   node tools/demo-seed/generate.mjs            # 写入 demo/seed
 *   node tools/demo-seed/generate.mjs --json     # 输出 JSON 摘要
 *   node tools/demo-seed/generate.mjs --out <dir>
 *
 * 确定性：不使用 Math.random / Date.now；生成时间固定为 PACK_GENERATED_AT。
 */

import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const GENERATOR_VERSION = '1.1.0';
export const PACK_ID = 'demo-物料360';
export const PACK_DATE = '2026-12-02';
export const PACK_GENERATED_AT = '2026-12-02T00:00:00+08:00';
export const WORKSPACE_ID = 'demo-ontology';
export const MODEL_ID = 'demo-ontology';
export const MODEL_VERSION = '1.0';
export const SOURCE_SPEC = 'docs/discussions/2026-12-02-demo-workspace-seed-spec.md';
export const SOURCE_SPEC_VERSION = '1.1.1';
export const XLSX_NAME = 'demo-物料360-样例数据-20261202.xlsx';
export const SEED_NAME = 'seed.json';
export const MANIFEST_NAME = 'manifest.json';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..');
const DEFAULT_OUT = join(REPO_ROOT, 'demo', 'seed');

// ---------------------------------------------------------------------------
// 1. 与内核对齐的对象/属性/关系定义（只读自 active 模型，未改任何数据）
// ---------------------------------------------------------------------------

const OBJECT_SCHEMA = {
  'object-poc-material': {
    name: '物料',
    key: 'poc_material',
    properties: [
      ['property-poc-material-code', '物料编码', 'material_code', 'string'],
      ['property-poc-material-name', '物料名称', 'material_name', 'string'],
      ['property-poc-material-type', '物料类型', 'material_type', 'string'],
      ['property-poc-material-base-unit', '基本计量单位', 'base_unit', 'string'],
      ['property-poc-material-mfg-lead-time', '制造提前期(D)', 'manufacturing_lead_time_days', 'number'],
      ['property-poc-material-pur-lead-time', '采购提前期(D)', 'purchase_lead_time_days', 'number'],
      ['property-poc-material-safety-stock', '安全库存量', 'safety_stock_qty', 'number'],
      ['property-poc-material-min-order-batch', '最小起订/生产批量', 'min_order_batch_qty', 'number'],
      ['property-poc-material-min-pack', '最小包装量', 'min_pack_qty', 'number'],
      ['property-poc-material-key-material', '关键物料', 'key_material', 'string'],
      ['property-poc-material-long-lead', '长周期物料', 'long_lead_material', 'string'],
      ['property-poc-material-quality-grade', '质量等级', 'quality_grade', 'string'],
      ['property-poc-material-substitute', '替代料编号', 'substitute_material_code', 'string'],
      ['property-poc-material-assembly-scrap', '装配报废（%）', 'assembly_scrap_percent', 'number'],
    ],
  },
  'object-poc-inventory': {
    name: '库存情况',
    key: 'poc_inventory',
    properties: [
      ['property-poc-inv-id', '库存记录标识', 'inventory_record_id', 'string'],
      ['property-poc-inv-material', '物料编码', 'material_code', 'string'],
      ['property-poc-inv-warehouse', '仓库编码', 'warehouse_code', 'string'],
      ['property-poc-inv-total', '库存总数量', 'total_qty', 'number'],
      ['property-poc-inv-frozen', '冻结量', 'frozen_qty', 'number'],
      ['property-poc-inv-allocated', '已分配量', 'allocated_qty', 'number'],
      ['property-poc-inv-transit', '在途量', 'in_transit_qty', 'number'],
      ['property-poc-inv-available', '可用库存', 'available_qty', 'number'],
      ['property-poc-inv-batch', '批次号', 'batch_no', 'string'],
      ['property-poc-inv-batch-status', '批次状态', 'batch_status', 'string'],
      ['property-poc-inv-timepoint', '库存时间点', 'inventory_time_point', 'date'],
      ['property-poc-inv-sync', '最后同步时间', 'last_sync_time', 'date'],
    ],
  },
  'object-poc-warehouse': {
    name: '仓库',
    key: 'poc_warehouse',
    properties: [
      ['property-poc-warehouse-code', '仓库编码', 'warehouse_code', 'string'],
      ['property-poc-warehouse-field1', '字段1（待确认）', 'field1_pending', 'string'],
      ['property-poc-warehouse-status', '启用状态', 'enable_status', 'string'],
      ['property-poc-warehouse-negative', '是否允许负库存', 'allow_negative_stock', 'string'],
      ['property-poc-warehouse-bin-mgmt', '是否启用货位管理', 'bin_management_enabled', 'string'],
    ],
  },
  'object-poc-supplier': {
    name: '供应商',
    key: 'poc_supplier',
    properties: [
      ['property-poc-supplier-code', '供应商编码', 'supplier_code', 'string'],
      ['property-poc-supplier-name', '供应商名称', 'supplier_name', 'string'],
      ['property-poc-supplier-grade', '等级', 'supplier_grade', 'string'],
      ['property-poc-supplier-otd', '交付准时率(%)', 'delivery_on_time_rate', 'number'],
      ['property-poc-supplier-strategic', '是否战略供应商', 'is_strategic_supplier', 'string'],
    ],
  },
  'object-poc-purchase-order': {
    name: '采购订单主体',
    key: 'poc_purchase_order',
    properties: [
      ['property-poc-poh-id', '采购订单标识', 'purchase_order_id', 'string'],
      ['property-poc-poh-supplier', '供应商编码', 'supplier_code', 'string'],
      ['property-poc-poh-status', '采购状态', 'purchase_status', 'string'],
      ['property-poc-poh-order-date', '下单日期', 'order_date', 'date'],
      ['property-poc-poh-promised', '承诺到货日期', 'promised_arrival_date', 'date'],
    ],
  },
  'object-poc-purchase-order-line': {
    name: '采购订单明细',
    key: 'poc_purchase_order_line',
    properties: [
      ['property-poc-pol-id', '采购明细标识', 'purchase_line_id', 'string'],
      ['property-poc-pol-order', '采购订单标识', 'purchase_order_id', 'string'],
      ['property-poc-pol-material', '物料编码', 'material_code', 'string'],
      ['property-poc-pol-ordered', '订购数量', 'ordered_qty', 'number'],
      ['property-poc-pol-received', '已收数量', 'received_qty', 'number'],
      ['property-poc-pol-open', '未交数量', 'open_qty', 'number'],
      ['property-poc-pol-promised', '承诺到货日期', 'promised_arrival_date', 'date'],
      ['property-poc-pol-expected', '预计到货日期', 'expected_arrival_date', 'date'],
      ['property-poc-pol-delay', '延误风险标记', 'delay_risk_flag', 'string'],
    ],
  },
  'object-poc-bom': {
    name: 'BOM',
    key: 'poc_bom',
    properties: [
      ['property-poc-bom-version', 'BOM 版本', 'bom_version', 'string'],
      ['property-poc-bom-parent', '父项物料编码', 'parent_material_code', 'string'],
      ['property-poc-bom-child', '子项物料编码', 'child_material_code', 'string'],
      ['property-poc-bom-qty', '单台用量', 'qty_per_unit', 'number'],
      ['property-poc-bom-process-quota', '工艺定额', 'process_quota', 'number'],
      ['property-poc-bom-hours', '制造工时', 'manufacturing_hours', 'number'],
      ['property-poc-bom-effective', '生效日期', 'effective_date', 'date'],
      ['property-poc-bom-expiry', '失效日期', 'expiry_date', 'date'],
      ['property-poc-bom-ecn', '工程变更通知编号', 'ecn_no', 'string'],
    ],
  },
};

export const OBJECTS = Object.entries(OBJECT_SCHEMA).map(([objectTypeId, def]) => ({
  objectTypeId,
  name: def.name,
  objectTypeKey: def.key,
  propertyCount: def.properties.length,
  properties: def.properties.map(([propertyId, name, key, kind]) => ({ propertyId, name, key, kind })),
}));

const RELATION_SCHEMA = [
  ['relation-poc-inventory-material', '库存情况对应物料', 'object-poc-inventory', 'object-poc-material', 'n:1', '库存记录通过物料编码指向物料。'],
  ['relation-poc-inventory-warehouse', '库存情况对应仓库', 'object-poc-inventory', 'object-poc-warehouse', 'n:1', '库存记录通过仓库编码指向仓库。'],
  ['relation-poc-purchase-order-supplier', '采购订单对应供应商', 'object-poc-purchase-order', 'object-poc-supplier', 'n:1', '采购订单通过供应商编码指向供应商。'],
  ['relation-poc-purchase-order-line-order', '采购订单明细所属采购订单', 'object-poc-purchase-order-line', 'object-poc-purchase-order', 'n:1', '采购订单明细通过采购订单标识归属采购订单。'],
  ['relation-poc-purchase-order-line-material', '采购订单明细对应物料', 'object-poc-purchase-order-line', 'object-poc-material', 'n:1', '采购订单明细通过物料编码指向物料。'],
  ['relation-poc-bom-parent-material', 'BOM父项物料', 'object-poc-bom', 'object-poc-material', 'n:1', 'BOM行的父项物料编码指向物料。'],
  ['relation-poc-bom-child-material', 'BOM子项物料', 'object-poc-bom', 'object-poc-material', 'n:1', 'BOM行的子项物料编码指向物料。'],
];

export const RELATIONS = RELATION_SCHEMA.map(([relationId, name, from, to, cardinality, description]) => ({
  relationId,
  name,
  from,
  to,
  cardinality,
  description,
}));

// ---------------------------------------------------------------------------
// 2. 业务数据（全部显式、确定性；不随机）
// ---------------------------------------------------------------------------

// §4.3 hero 主数据 + 其余按编码规则补齐到 24 条。
const MATERIALS = [
  { code: 'MAT-1001', name: '6061 铝合金棒', type: '原材料', unit: 'KG', mfgLead: 0, purLead: 30, safety: 500, minBatch: 100, grade: 'A' },
  { code: 'MAT-1002', name: '304 不锈钢板', type: '原材料', unit: 'KG', mfgLead: 0, purLead: 25, safety: 300, minBatch: 100, grade: 'A' },
  { code: 'MAT-1003', name: '丁腈密封圈', type: '原材料', unit: 'PC', mfgLead: 0, purLead: 15, safety: 1000, minBatch: 500, grade: 'B' },
  { code: 'MAT-1004', name: '深沟球轴承 6205', type: '原材料', unit: 'PC', mfgLead: 0, purLead: 20, safety: 600, minBatch: 200, grade: 'A' },
  { code: 'MAT-1005', name: '伺服电机', type: '原材料', unit: 'PC', mfgLead: 0, purLead: 45, safety: 80, minBatch: 20, grade: 'A' },
  { code: 'MAT-1006', name: '航空插头 M12', type: '原材料', unit: 'PC', mfgLead: 0, purLead: 35, safety: 400, minBatch: 100, grade: 'B' },
  { code: 'MAT-1007', name: '冷轧钢带', type: '原材料', unit: 'KG', mfgLead: 0, purLead: 28, safety: 800, minBatch: 200, grade: 'A' },
  { code: 'MAT-1008', name: '润滑脂', type: '原材料', unit: 'KG', mfgLead: 0, purLead: 10, safety: 150, minBatch: 50, grade: 'C' },

  { code: 'MAT-2001', name: '电机壳体', type: '半成品', unit: 'PC', mfgLead: 12, purLead: 0, safety: 60, minBatch: 30, grade: 'A' },
  { code: 'MAT-2002', name: '精密齿轮轴', type: '半成品', unit: 'PC', mfgLead: 15, purLead: 0, safety: 40, minBatch: 20, grade: 'A' },
  { code: 'MAT-2003', name: '减速器箱体', type: '半成品', unit: 'PC', mfgLead: 18, purLead: 0, safety: 35, minBatch: 15, grade: 'A' },
  { code: 'MAT-2004', name: '定子绕组', type: '半成品', unit: 'PC', mfgLead: 10, purLead: 0, safety: 50, minBatch: 25, grade: 'B' },
  { code: 'MAT-2005', name: '编码器组件', type: '半成品', unit: 'PC', mfgLead: 8, purLead: 0, safety: 30, minBatch: 10, grade: 'B' },
  { code: 'MAT-2006', name: '制动器组件', type: '半成品', unit: 'PC', mfgLead: 9, purLead: 0, safety: 25, minBatch: 10, grade: 'B' },
  { code: 'MAT-2007', name: '输出法兰', type: '半成品', unit: 'PC', mfgLead: 11, purLead: 0, safety: 45, minBatch: 20, grade: 'A' },
  { code: 'MAT-2008', name: '线束总成', type: '半成品', unit: 'PC', mfgLead: 6, purLead: 0, safety: 70, minBatch: 30, grade: 'B' },

  { code: 'MAT-3001', name: '伺服电机总成', type: '成品', unit: 'PC', mfgLead: 3, purLead: 0, safety: 40, minBatch: 10, grade: 'A' },
  { code: 'MAT-3002', name: '减速器总成', type: '成品', unit: 'PC', mfgLead: 4, purLead: 0, safety: 25, minBatch: 8, grade: 'A' },
  { code: 'MAT-3003', name: '伺服关节模组', type: '成品', unit: 'PC', mfgLead: 5, purLead: 0, safety: 20, minBatch: 5, grade: 'A' },
  { code: 'MAT-3004', name: '精密行星减速机', type: '成品', unit: 'PC', mfgLead: 6, purLead: 0, safety: 18, minBatch: 5, grade: 'A' },
  { code: 'MAT-3005', name: '直线执行器', type: '成品', unit: 'PC', mfgLead: 5, purLead: 0, safety: 15, minBatch: 5, grade: 'B' },
  { code: 'MAT-3006', name: '一体化关节', type: '成品', unit: 'PC', mfgLead: 7, purLead: 0, safety: 12, minBatch: 4, grade: 'A' },
  { code: 'MAT-3007', name: '电机驱动单元', type: '成品', unit: 'PC', mfgLead: 4, purLead: 0, safety: 22, minBatch: 6, grade: 'B' },
  { code: 'MAT-3008', name: '定制伺服系统', type: '成品', unit: 'PC', mfgLead: 8, purLead: 0, safety: 10, minBatch: 3, grade: 'A' },
];

// 仓库对象无“名称”属性（内核只有 code / field1 待确认 / 状态 / 负库存 / 货位），
// 名称仅作为 seed 元数据 label，不写进对象属性。
const WAREHOUSES = [
  { code: 'WH-SH-01', label: '上海中心仓', status: '启用', negative: '否', binMgmt: '是' },
  { code: 'WH-SZ-01', label: '苏州线边仓', status: '启用', negative: '是', binMgmt: '否' },
];

const SUPPLIERS = [
  { code: 'SUP-001', name: '华擎精密机械', grade: 'A', otd: 98.5, strategic: '是' },
  { code: 'SUP-002', name: '恒力金属材料', grade: 'B', otd: 92.0, strategic: '否' },
  { code: 'SUP-003', name: '东辰密封科技', grade: 'A', otd: 96.8, strategic: '是' },
  { code: 'SUP-004', name: '精工轴承', grade: 'A', otd: 97.2, strategic: '是' },
  { code: 'SUP-005', name: '蓝海线束', grade: 'B', otd: 90.5, strategic: '否' },
  { code: 'SUP-006', name: '瑞达紧固件', grade: 'C', otd: 85.0, strategic: '否' },
  { code: 'SUP-007', name: '鸿运电机', grade: 'B', otd: 93.6, strategic: '否' },
  { code: 'SUP-008', name: '博世控制器', grade: 'A', otd: 99.0, strategic: '是' },
];

const PURCHASE_ORDERS = [
  { id: 'PO-2026-1201', supplier: 'SUP-001', status: '部分到货', orderDate: '2026-11-28', promised: '2026-12-05' },
  { id: 'PO-2026-1202', supplier: 'SUP-002', status: '部分到货', orderDate: '2026-11-27', promised: '2026-12-03' },
  { id: 'PO-2026-1203', supplier: 'SUP-003', status: '已下达', orderDate: '2026-11-29', promised: '2026-12-06' },
  { id: 'PO-2026-1204', supplier: 'SUP-004', status: '已到货', orderDate: '2026-11-20', promised: '2026-11-30' },
  { id: 'PO-2026-1205', supplier: 'SUP-005', status: '已下达', orderDate: '2026-11-30', promised: '2026-12-08' },
  { id: 'PO-2026-1206', supplier: 'SUP-006', status: '部分到货', orderDate: '2026-11-26', promised: '2026-12-02' },
  { id: 'PO-2026-1207', supplier: 'SUP-007', status: '已下达', orderDate: '2026-12-01', promised: '2026-12-09' },
  { id: 'PO-2026-1208', supplier: 'SUP-008', status: '已下达', orderDate: '2026-12-01', promised: '2026-12-10' },
];

// [采购订单, 物料, 订购, 已收, 预计到货, 延误风险]
const PURCHASE_LINES = [
  ['PO-2026-1201', 'MAT-1001', 500, 200, '2026-12-08', '是'],
  ['PO-2026-1201', 'MAT-2001', 60, 20, '2026-12-05', '否'],
  ['PO-2026-1201', 'MAT-1004', 600, 0, '2026-12-10', '是'],

  ['PO-2026-1202', 'MAT-1002', 400, 250, '2026-12-06', '是'],
  ['PO-2026-1202', 'MAT-1007', 300, 300, '2026-12-03', '否'],
  ['PO-2026-1202', 'MAT-1001', 200, 0, '2026-12-07', '是'],

  ['PO-2026-1203', 'MAT-1003', 2000, 0, '2026-12-06', '否'],
  ['PO-2026-1203', 'MAT-1006', 500, 0, '2026-12-09', '是'],
  ['PO-2026-1203', 'MAT-2008', 100, 0, '2026-12-06', '否'],

  ['PO-2026-1204', 'MAT-1004', 800, 800, '2026-11-30', '否'],
  ['PO-2026-1204', 'MAT-2002', 40, 40, '2026-11-30', '否'],
  ['PO-2026-1204', 'MAT-1005', 20, 20, '2026-11-30', '否'],

  ['PO-2026-1205', 'MAT-1006', 600, 0, '2026-12-12', '是'],
  ['PO-2026-1205', 'MAT-2008', 150, 0, '2026-12-08', '否'],
  ['PO-2026-1205', 'MAT-1003', 300, 0, '2026-12-11', '是'],

  ['PO-2026-1206', 'MAT-1002', 500, 300, '2026-12-06', '是'],
  ['PO-2026-1206', 'MAT-1007', 400, 400, '2026-12-02', '否'],
  ['PO-2026-1206', 'MAT-1004', 300, 100, '2026-12-07', '是'],

  ['PO-2026-1207', 'MAT-1005', 60, 0, '2026-12-09', '否'],
  ['PO-2026-1207', 'MAT-2004', 80, 0, '2026-12-13', '是'],
  ['PO-2026-1207', 'MAT-2001', 40, 0, '2026-12-09', '否'],

  ['PO-2026-1208', 'MAT-1006', 400, 0, '2026-12-10', '否'],
  ['PO-2026-1208', 'MAT-2005', 60, 0, '2026-12-14', '是'],
  ['PO-2026-1208', 'MAT-2007', 30, 0, '2026-12-10', '否'],
];

const BOM_STRUCTURE = {
  'MAT-3001': [['MAT-2001', 1], ['MAT-2002', 1], ['MAT-1004', 2], ['MAT-1005', 1]],
  'MAT-3002': [['MAT-2003', 1], ['MAT-2002', 2], ['MAT-1004', 4], ['MAT-1007', 3]],
  'MAT-3003': [['MAT-2001', 1], ['MAT-2003', 1], ['MAT-1003', 4], ['MAT-2005', 1]],
  'MAT-3004': [['MAT-2003', 1], ['MAT-2002', 3], ['MAT-1004', 6], ['MAT-1002', 2]],
  'MAT-3005': [['MAT-2001', 1], ['MAT-2007', 1], ['MAT-1004', 2], ['MAT-1008', 0.5]],
  'MAT-3006': [['MAT-2001', 1], ['MAT-2005', 1], ['MAT-2006', 1], ['MAT-1003', 6]],
  'MAT-3007': [['MAT-2004', 1], ['MAT-2005', 1], ['MAT-1006', 2], ['MAT-1007', 1]],
  'MAT-3008': [['MAT-1001', 5], ['MAT-1002', 4], ['MAT-2002', 2], ['MAT-2003', 2]],
};

const HERO_INVENTORY = [
  { id: 'INV-0001', material: 'MAT-1001', warehouse: 'WH-SH-01', batch: 'B20261201', total: 800, frozen: 0, allocated: 200, transit: 100, status: '合格' },
  { id: 'INV-0002', material: 'MAT-2001', warehouse: 'WH-SH-01', batch: 'B20261201', total: 120, frozen: 10, allocated: 30, transit: 20, status: '合格' },
  { id: 'INV-0003', material: 'MAT-3001', warehouse: 'WH-SH-01', batch: 'B20261202', total: 35, frozen: 5, allocated: 10, transit: 0, status: '合格' },
  { id: 'INV-0004', material: 'MAT-3002', warehouse: 'WH-SH-01', batch: 'B20261202', total: 18, frozen: 0, allocated: 8, transit: 0, status: '合格' },
  { id: 'INV-0005', material: 'MAT-1004', warehouse: 'WH-SZ-01', batch: 'B20261130', total: 240, frozen: 0, allocated: 40, transit: 60, status: '合格' },
  { id: 'INV-0006', material: 'MAT-1003', warehouse: 'WH-SZ-01', batch: 'B20261128', total: 1200, frozen: 100, allocated: 300, transit: 0, status: '合格' },
];

const HERO_MATERIAL_CODES = ['MAT-1001', 'MAT-1002', 'MAT-1003', 'MAT-1004', 'MAT-1005', 'MAT-2001', 'MAT-2002', 'MAT-3001', 'MAT-3002'];
const HERO_INVENTORY_IDS = ['INV-0001', 'INV-0002', 'INV-0003', 'INV-0004', 'INV-0005', 'INV-0006'];
const TIME_POINT = '2026-12-02';

// ---------------------------------------------------------------------------
// 3. 实例构造
// ---------------------------------------------------------------------------

function buildInventory() {
  const rows = HERO_INVENTORY.map((row) => ({
    ...row,
    available: row.total - row.frozen - row.allocated + row.transit,
  }));
  const used = new Set(rows.map((row) => `${row.material}|${row.warehouse}`));
  let sequence = rows.length;

  for (let materialIndex = 0; materialIndex < MATERIALS.length; materialIndex += 1) {
    const material = MATERIALS[materialIndex];
    for (let warehouseIndex = 0; warehouseIndex < WAREHOUSES.length; warehouseIndex += 1) {
      const warehouse = WAREHOUSES[warehouseIndex];
      const key = `${material.code}|${warehouse.code}`;
      if (used.has(key)) continue;
      used.add(key);

      const seed = materialIndex * 17 + warehouseIndex * 7 + 3;
      const base = material.type === '原材料' ? 900 : material.type === '半成品' ? 160 : 60;
      const total = base + ((seed * 37) % Math.max(40, Math.round(base * 0.8)));
      const frozen = seed % 11 === 0 ? 5 + (seed % 6) : 0;
      const allocated = Math.round(total * 0.15) + (seed % 7);
      const transit = material.type === '原材料'
        ? Math.round(total * 0.1)
        : seed % 3 === 0 ? Math.round(total * 0.08) : 0;
      const available = total - frozen - allocated + transit;

      sequence += 1;
      rows.push({
        id: `INV-${String(sequence).padStart(4, '0')}`,
        material: material.code,
        warehouse: warehouse.code,
        batch: `B202612${String(1 + (seed % 7)).padStart(2, '0')}`,
        total,
        frozen,
        allocated,
        transit,
        available,
        status: '合格',
      });
    }
  }
  return rows;
}

function materialValues(material) {
  return {
    'property-poc-material-code': material.code,
    'property-poc-material-name': material.name,
    'property-poc-material-type': material.type,
    'property-poc-material-base-unit': material.unit,
    'property-poc-material-mfg-lead-time': material.mfgLead,
    'property-poc-material-pur-lead-time': material.purLead,
    'property-poc-material-safety-stock': material.safety,
    'property-poc-material-min-order-batch': material.minBatch,
    'property-poc-material-quality-grade': material.grade,
  };
}

function inventoryValues(row) {
  return {
    'property-poc-inv-id': row.id,
    'property-poc-inv-material': row.material,
    'property-poc-inv-warehouse': row.warehouse,
    'property-poc-inv-total': row.total,
    'property-poc-inv-frozen': row.frozen,
    'property-poc-inv-allocated': row.allocated,
    'property-poc-inv-transit': row.transit,
    'property-poc-inv-available': row.available,
    'property-poc-inv-batch': row.batch,
    'property-poc-inv-batch-status': row.status,
    'property-poc-inv-timepoint': TIME_POINT,
    'property-poc-inv-sync': TIME_POINT,
  };
}

function warehouseValues(warehouse) {
  return {
    'property-poc-warehouse-code': warehouse.code,
    'property-poc-warehouse-status': warehouse.status,
    'property-poc-warehouse-negative': warehouse.negative,
    'property-poc-warehouse-bin-mgmt': warehouse.binMgmt,
  };
}

function supplierValues(supplier) {
  return {
    'property-poc-supplier-code': supplier.code,
    'property-poc-supplier-name': supplier.name,
    'property-poc-supplier-grade': supplier.grade,
    'property-poc-supplier-otd': supplier.otd,
    'property-poc-supplier-strategic': supplier.strategic,
  };
}

function purchaseOrderValues(order) {
  return {
    'property-poc-poh-id': order.id,
    'property-poc-poh-supplier': order.supplier,
    'property-poc-poh-status': order.status,
    'property-poc-poh-order-date': order.orderDate,
    'property-poc-poh-promised': order.promised,
  };
}

function buildPurchaseLines() {
  const byOrder = new Map();
  for (const [orderId, materialCode, ordered, received, expected, delay] of PURCHASE_LINES) {
    if (!byOrder.has(orderId)) byOrder.set(orderId, []);
    byOrder.get(orderId).push({ materialCode, ordered, received, expected, delay });
  }

  const lines = [];
  for (const order of PURCHASE_ORDERS) {
    const entries = byOrder.get(order.id) ?? [];
    entries.forEach((entry, index) => {
      const lineId = `POL-${order.id.slice(3)}-${String(index + 1).padStart(2, '0')}`;
      const open = entry.ordered - entry.received;
      if (open < 0) throw new Error(`采购行 ${lineId} 已收数量大于订购数量`);
      lines.push({
        lineId,
        orderId: order.id,
        materialCode: entry.materialCode,
        ordered: entry.ordered,
        received: entry.received,
        open,
        promised: order.promised,
        expected: entry.expected,
        delay: entry.delay,
      });
    });
  }
  return lines;
}

function buildBomRows() {
  const parents = MATERIALS.filter((material) => material.type === '成品');
  const rows = [];
  for (const parent of parents) {
    const components = BOM_STRUCTURE[parent.code];
    if (!components) throw new Error(`缺少成品 ${parent.code} 的 BOM 结构`);
    components.forEach(([childCode, qty], index) => {
      const rowIndex = rows.length;
      rows.push({
        objectId: `demo-bom-${parent.code}-${String(index + 1).padStart(2, '0')}`,
        businessKey: `${parent.code}/${childCode}`,
        parentCode: parent.code,
        childCode,
        qty,
        processQuota: Number((qty * 1.02).toFixed(2)),
        hours: Number((0.6 + rowIndex * 0.15).toFixed(2)),
        effective: '2026-01-01',
        expiry: '2027-12-31',
        ecn: `ECN-2026-${String(parents.indexOf(parent) + 1).padStart(3, '0')}`,
      });
    });
  }
  return rows;
}

// 规格 v1.1.1 §4.9：businessKey 组成与 canonical 形式。
const BUSINESS_KEY_PARTS = {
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

function normalizeBusinessValue(value) {
  const normalized = String(value ?? '').trim().normalize('NFKC').toUpperCase();
  if (!normalized) throw new Error('businessKey 值为空');
  return normalized;
}

function canonicalBusinessKey(objectTypeId, parts) {
  const suffix = parts
    .map((part) => `${part.name}=${encodeURIComponent(normalizeBusinessValue(part.value))}`)
    .join('|');
  return `${objectTypeId}|${suffix}`;
}

function decorateInstances(instances) {
  const decorated = {};
  for (const [objectTypeId, rows] of Object.entries(instances)) {
    const keySpec = BUSINESS_KEY_PARTS[objectTypeId];
    if (!keySpec) throw new Error(`缺少 businessKey 定义：${objectTypeId}`);
    decorated[objectTypeId] = rows.map((instance) => {
      const parts = keySpec.map(([name, propertyId]) => {
        const value = instance.values[propertyId];
        if (value === undefined || value === null || String(value).trim() === '') {
          throw new Error(`${objectTypeId} ${instance.objectId} 缺少 businessKey 属性 ${propertyId}`);
        }
        return { name, value: normalizeBusinessValue(value) };
      });
      const canonical = canonicalBusinessKey(objectTypeId, parts);
      return {
        objectId: instance.objectId,
        businessKey: instance.businessKey,
        businessKeyParts: parts,
        canonicalBusinessKey: canonical,
        businessKeyHash: createHash('sha256').update(canonical, 'utf8').digest('hex'),
        ...(instance.label ? { label: instance.label } : {}),
        values: instance.values,
      };
    });
  }
  return decorated;
}

function buildSeedData() {
  const inventory = buildInventory();
  const purchaseLines = buildPurchaseLines();
  const bomRows = buildBomRows();

  const materialIdByCode = new Map(MATERIALS.map((material) => [material.code, `demo-material-${material.code}`]));
  const warehouseIdByCode = new Map(WAREHOUSES.map((warehouse) => [warehouse.code, `demo-warehouse-${warehouse.code}`]));
  const supplierIdByCode = new Map(SUPPLIERS.map((supplier) => [supplier.code, `demo-supplier-${supplier.code}`]));
  const purchaseOrderIdById = new Map(PURCHASE_ORDERS.map((order) => [order.id, `demo-po-${order.id}`]));
  const inventoryIdById = new Map(inventory.map((row) => [row.id, `demo-inventory-${row.id}`]));
  const purchaseLineIdById = new Map(purchaseLines.map((line) => [line.lineId, `demo-pol-${line.lineId}`]));

  const instances = decorateInstances({
    'object-poc-material': MATERIALS.map((material) => ({
      objectId: materialIdByCode.get(material.code),
      businessKey: material.code,
      values: materialValues(material),
    })),
    'object-poc-inventory': inventory.map((row) => ({
      objectId: inventoryIdById.get(row.id),
      businessKey: row.id,
      values: inventoryValues(row),
    })),
    'object-poc-warehouse': WAREHOUSES.map((warehouse) => ({
      objectId: warehouseIdByCode.get(warehouse.code),
      businessKey: warehouse.code,
      label: warehouse.label,
      values: warehouseValues(warehouse),
    })),
    'object-poc-supplier': SUPPLIERS.map((supplier) => ({
      objectId: supplierIdByCode.get(supplier.code),
      businessKey: supplier.code,
      values: supplierValues(supplier),
    })),
    'object-poc-purchase-order': PURCHASE_ORDERS.map((order) => ({
      objectId: purchaseOrderIdById.get(order.id),
      businessKey: order.id,
      values: purchaseOrderValues(order),
    })),
    'object-poc-purchase-order-line': purchaseLines.map((line) => ({
      objectId: purchaseLineIdById.get(line.lineId),
      businessKey: line.lineId,
      values: {
        'property-poc-pol-id': line.lineId,
        'property-poc-pol-order': line.orderId,
        'property-poc-pol-material': line.materialCode,
        'property-poc-pol-ordered': line.ordered,
        'property-poc-pol-received': line.received,
        'property-poc-pol-open': line.open,
        'property-poc-pol-promised': line.promised,
        'property-poc-pol-expected': line.expected,
        'property-poc-pol-delay': line.delay,
      },
    })),
    'object-poc-bom': bomRows.map((row) => ({
      objectId: row.objectId,
      businessKey: row.businessKey,
      values: {
        'property-poc-bom-version': '1.0',
        'property-poc-bom-parent': row.parentCode,
        'property-poc-bom-child': row.childCode,
        'property-poc-bom-qty': row.qty,
        'property-poc-bom-process-quota': row.processQuota,
        'property-poc-bom-hours': row.hours,
        'property-poc-bom-effective': row.effective,
        'property-poc-bom-expiry': row.expiry,
        'property-poc-bom-ecn': row.ecn,
      },
    })),
  });

  const relationshipInstances = [];
  const pushRelation = (relationId, from, to, joinKey) => {
    relationshipInstances.push({ relationId, from, to, joinKey });
  };

  for (const row of inventory) {
    pushRelation(
      'relation-poc-inventory-material',
      { objectTypeId: 'object-poc-inventory', objectId: inventoryIdById.get(row.id), businessKey: row.id },
      { objectTypeId: 'object-poc-material', objectId: materialIdByCode.get(row.material), businessKey: row.material },
      { name: '物料编码', value: row.material },
    );
  }
  for (const row of inventory) {
    pushRelation(
      'relation-poc-inventory-warehouse',
      { objectTypeId: 'object-poc-inventory', objectId: inventoryIdById.get(row.id), businessKey: row.id },
      { objectTypeId: 'object-poc-warehouse', objectId: warehouseIdByCode.get(row.warehouse), businessKey: row.warehouse },
      { name: '仓库编码', value: row.warehouse },
    );
  }
  for (const order of PURCHASE_ORDERS) {
    pushRelation(
      'relation-poc-purchase-order-supplier',
      { objectTypeId: 'object-poc-purchase-order', objectId: purchaseOrderIdById.get(order.id), businessKey: order.id },
      { objectTypeId: 'object-poc-supplier', objectId: supplierIdByCode.get(order.supplier), businessKey: order.supplier },
      { name: '供应商编码', value: order.supplier },
    );
  }
  for (const line of purchaseLines) {
    pushRelation(
      'relation-poc-purchase-order-line-order',
      { objectTypeId: 'object-poc-purchase-order-line', objectId: purchaseLineIdById.get(line.lineId), businessKey: line.lineId },
      { objectTypeId: 'object-poc-purchase-order', objectId: purchaseOrderIdById.get(line.orderId), businessKey: line.orderId },
      { name: '采购订单标识', value: line.orderId },
    );
  }
  for (const line of purchaseLines) {
    pushRelation(
      'relation-poc-purchase-order-line-material',
      { objectTypeId: 'object-poc-purchase-order-line', objectId: purchaseLineIdById.get(line.lineId), businessKey: line.lineId },
      { objectTypeId: 'object-poc-material', objectId: materialIdByCode.get(line.materialCode), businessKey: line.materialCode },
      { name: '物料编码', value: line.materialCode },
    );
  }
  for (const row of bomRows) {
    pushRelation(
      'relation-poc-bom-parent-material',
      { objectTypeId: 'object-poc-bom', objectId: row.objectId, businessKey: row.businessKey },
      { objectTypeId: 'object-poc-material', objectId: materialIdByCode.get(row.parentCode), businessKey: row.parentCode },
      { name: '父项物料编码', value: row.parentCode },
    );
  }
  for (const row of bomRows) {
    pushRelation(
      'relation-poc-bom-child-material',
      { objectTypeId: 'object-poc-bom', objectId: row.objectId, businessKey: row.businessKey },
      { objectTypeId: 'object-poc-material', objectId: materialIdByCode.get(row.childCode), businessKey: row.childCode },
      { name: '子项物料编码', value: row.childCode },
    );
  }

  const instancesByObject = Object.fromEntries(Object.entries(instances).map(([objectTypeId, rows]) => [objectTypeId, rows.length]));
  const relationshipInstancesByRelation = Object.fromEntries(RELATIONS.map((relation) => [
    relation.relationId,
    relationshipInstances.filter((instance) => instance.relationId === relation.relationId).length,
  ]));

  const safetyByCode = new Map(MATERIALS.map((material) => [material.code, material.safety]));
  const gaps = inventory
    .map((row) => {
      const safetyStock = safetyByCode.get(row.material) ?? 0;
      return {
        inventoryId: row.id,
        materialCode: row.material,
        available: row.available,
        safetyStock,
        gap: row.available - safetyStock,
        isHeroGap: ['INV-0003', 'INV-0004'].includes(row.id),
      };
    })
    .filter((row) => row.gap < 0);

  const counts = {
    objectTypes: OBJECTS.length,
    relationTypes: RELATIONS.length,
    sheets: 7,
    instances: Object.values(instancesByObject).reduce((sum, value) => sum + value, 0),
    instancesByObject,
    relationshipInstances: relationshipInstances.length,
    relationshipInstancesByRelation,
  };

  const mappingCoverage = Object.fromEntries(OBJECTS.map((object) => {
    const sheet = SHEET_SPECS.find((spec) => spec.objectTypeId === object.objectTypeId);
    const mappedPropertyIds = sheet.columns.map((column) => column.propertyId);
    return [object.objectTypeId, {
      propertyCount: object.propertyCount,
      mappedPropertyCount: mappedPropertyIds.length,
      unmappedPropertyIds: object.properties
        .map((property) => property.propertyId)
        .filter((propertyId) => !mappedPropertyIds.includes(propertyId)),
    }];
  }));

  const data = {
    pack: {
      packId: PACK_ID,
      packVersion: '1.1.0',
      packDate: PACK_DATE,
      generatedAt: PACK_GENERATED_AT,
      generatedAtKind: 'fixed-pack-timestamp',
      seeded: true,
      workspaceId: WORKSPACE_ID,
      modelId: MODEL_ID,
      modelVersion: MODEL_VERSION,
      sourceSpec: SOURCE_SPEC,
      sourceSpecVersion: SOURCE_SPEC_VERSION,
      generatorPath: 'tools/demo-seed/generate.mjs',
      generatorVersion: GENERATOR_VERSION,
    },
    objects: OBJECTS,
    relations: RELATIONS,
    businessKeyConvention: {
      specSection: '§4.9',
      canonicalField: 'canonicalBusinessKey',
      hashField: 'businessKeyHash',
      partsField: 'businessKeyParts',
      format: '{objectTypeId}|{key1}={value1}|{key2}={value2}',
      normalization: 'trim + NFKC + uppercase；值中的 | 与 = 做 URL 编码',
      note: 'businessKey 是人工可读业务键；加载器以 canonicalBusinessKey 查找/创建 kernel ID，seedObjectId 仅包内引用。',
      definitions: Object.fromEntries(
        Object.entries(BUSINESS_KEY_PARTS).map(([objectTypeId, parts]) => [objectTypeId, parts.map(([name]) => name)]),
      ),
    },
    mappingCoverage,
    instances,
    relationshipInstances,
    heroRecords: {
      materialCodes: HERO_MATERIAL_CODES,
      inventoryIds: HERO_INVENTORY_IDS,
      suppliers: SUPPLIERS.map((supplier) => ({
        code: supplier.code,
        name: supplier.name,
        grade: supplier.grade,
        otd: supplier.otd,
        strategic: supplier.strategic,
      })),
      purchaseOrders: PURCHASE_ORDERS.map((order) => ({
        id: order.id,
        supplier: order.supplier,
        status: order.status,
        orderDate: order.orderDate,
        promised: order.promised,
      })),
      inventoryGaps: gaps,
      note: 'INV-0003 / INV-0004 可用库存低于安全库存，是库存健康幕的缺口样本；INV-0001 为健康样本；INV-0005 演示在途 + 已分配对可用量的影响。',
    },
    counts,
    specCorrections: [
      {
        id: 'C1',
        field: 'INV-0003 / INV-0004 的仓库编码',
        specValue: 'WH-SH-02（v1.0 hero 表）',
        implementedValue: 'WH-SH-01',
        reason: '规格 §4.2 只定义 2 个仓库（WH-SH-01 上海中心仓、WH-SZ-01 苏州线边仓），且 48 = 24 物料 × 2 仓库；WH-SH-02 不在仓库集合内。为保持 2 仓库 / 48 库存 / 216 关系的硬计数，两条 hero 库存落在上海中心仓；v1.1.1 已接受该修正。',
      },
      {
        id: 'C2',
        field: 'PO-2026-1201 采购状态',
        specValue: '已下达（v1.0）',
        implementedValue: '部分到货',
        reason: '示例行已有已收 200 / 20，v1.1.1 决定状态与实收一致。旧 seed 包 sha256 失效，本包为按 v1.1.1 重新生成的版本。',
      },
    ],
    notes: [
      '规格版本 v1.1.1；本包按 C1（仓库修正）与 C2（PO-2026-1201 部分到货）重新生成。',
      '全部数据显式定义，不使用随机数；两次生成字节一致。',
      '日期类型统一写 ISO-8601 文本（YYYY-MM-DD），不写 Excel 序列号。',
      '物料 14 个属性中 9 个有源列；最小包装量、关键物料、长周期物料、替代料编号、装配报废 5 个属性按规格“其余列留空，不伪造”不生成数据。',
      '仓库对象无名称属性；上海中心仓 / 苏州线边仓仅作为 seed 元数据 label，不写入对象属性。',
      'PO-2026-1201 按 v1.1.1 定为“部分到货”，与已收 200 / 20 一致。',
      '每个实例含 canonicalBusinessKey / businessKeyHash（规格 §4.9）；加载器必须据此映射 kernel ID，不得把 seedObjectId 当内核 ID。',
      '对象实例 ID 为 seed 内确定性 ID（demo-<type>-<businessKey>），不是内核生成 ID；入库时由 seeder 建立映射。',
      '本数据包只生成文件；不写数据库、不调 API、不发布模型。',
    ],
  };

  return data;
}

// ---------------------------------------------------------------------------
// 4. 工作簿列定义（列名与规格 §4.4 映射一致）
// ---------------------------------------------------------------------------

const SHEET_SPECS = [
  {
    name: '物料',
    objectTypeId: 'object-poc-material',
    columns: [
      { header: '物料编码', propertyId: 'property-poc-material-code' },
      { header: '物料名称', propertyId: 'property-poc-material-name' },
      { header: '物料类型', propertyId: 'property-poc-material-type' },
      { header: '基本计量单位', propertyId: 'property-poc-material-base-unit' },
      { header: '制造提前期(D)', propertyId: 'property-poc-material-mfg-lead-time' },
      { header: '采购提前期(D)', propertyId: 'property-poc-material-pur-lead-time' },
      { header: '安全库存量', propertyId: 'property-poc-material-safety-stock' },
      { header: '最小起订/生产批量', propertyId: 'property-poc-material-min-order-batch' },
      { header: '质量等级', propertyId: 'property-poc-material-quality-grade' },
    ],
  },
  {
    name: '库存情况',
    objectTypeId: 'object-poc-inventory',
    columns: [
      { header: '库存记录标识', propertyId: 'property-poc-inv-id' },
      { header: '物料编码', propertyId: 'property-poc-inv-material' },
      { header: '仓库编码', propertyId: 'property-poc-inv-warehouse' },
      { header: '库存总数量', propertyId: 'property-poc-inv-total' },
      { header: '冻结量', propertyId: 'property-poc-inv-frozen' },
      { header: '已分配量', propertyId: 'property-poc-inv-allocated' },
      { header: '在途量', propertyId: 'property-poc-inv-transit' },
      { header: '可用库存', propertyId: 'property-poc-inv-available' },
      { header: '批次号', propertyId: 'property-poc-inv-batch' },
      { header: '批次状态', propertyId: 'property-poc-inv-batch-status' },
      { header: '库存时间点', propertyId: 'property-poc-inv-timepoint' },
      { header: '最后同步时间', propertyId: 'property-poc-inv-sync' },
    ],
  },
  {
    name: '仓库',
    objectTypeId: 'object-poc-warehouse',
    columns: [
      { header: '仓库编码', propertyId: 'property-poc-warehouse-code' },
      { header: '启用状态', propertyId: 'property-poc-warehouse-status' },
      { header: '是否允许负库存', propertyId: 'property-poc-warehouse-negative' },
      { header: '是否启用货位管理', propertyId: 'property-poc-warehouse-bin-mgmt' },
    ],
  },
  {
    name: '供应商',
    objectTypeId: 'object-poc-supplier',
    columns: [
      { header: '供应商编码', propertyId: 'property-poc-supplier-code' },
      { header: '供应商名称', propertyId: 'property-poc-supplier-name' },
      { header: '等级', propertyId: 'property-poc-supplier-grade' },
      { header: '交付准时率(%)', propertyId: 'property-poc-supplier-otd' },
      { header: '是否战略供应商', propertyId: 'property-poc-supplier-strategic' },
    ],
  },
  {
    name: '采购订单主体',
    objectTypeId: 'object-poc-purchase-order',
    columns: [
      { header: '采购订单标识', propertyId: 'property-poc-poh-id' },
      { header: '供应商编码', propertyId: 'property-poc-poh-supplier' },
      { header: '采购状态', propertyId: 'property-poc-poh-status' },
      { header: '下单日期', propertyId: 'property-poc-poh-order-date' },
      { header: '承诺到货日期', propertyId: 'property-poc-poh-promised' },
    ],
  },
  {
    name: '采购订单明细',
    objectTypeId: 'object-poc-purchase-order-line',
    columns: [
      { header: '采购明细标识', propertyId: 'property-poc-pol-id' },
      { header: '采购订单标识', propertyId: 'property-poc-pol-order' },
      { header: '物料编码', propertyId: 'property-poc-pol-material' },
      { header: '订购数量', propertyId: 'property-poc-pol-ordered' },
      { header: '已收数量', propertyId: 'property-poc-pol-received' },
      { header: '未交数量', propertyId: 'property-poc-pol-open' },
      { header: '承诺到货日期', propertyId: 'property-poc-pol-promised' },
      { header: '预计到货日期', propertyId: 'property-poc-pol-expected' },
      { header: '延误风险标记', propertyId: 'property-poc-pol-delay' },
    ],
  },
  {
    name: 'BOM',
    objectTypeId: 'object-poc-bom',
    columns: [
      { header: 'BOM 版本', propertyId: 'property-poc-bom-version' },
      { header: '父项物料编码', propertyId: 'property-poc-bom-parent' },
      { header: '子项物料编码', propertyId: 'property-poc-bom-child' },
      { header: '单台用量', propertyId: 'property-poc-bom-qty' },
      { header: '工艺定额', propertyId: 'property-poc-bom-process-quota' },
      { header: '制造工时', propertyId: 'property-poc-bom-hours' },
      { header: '生效日期', propertyId: 'property-poc-bom-effective' },
      { header: '失效日期', propertyId: 'property-poc-bom-expiry' },
      { header: '工程变更通知编号', propertyId: 'property-poc-bom-ecn' },
    ],
  },
];

function buildSheets(data) {
  return SHEET_SPECS.map((spec) => {
    const rows = [spec.columns.map((column) => column.header)];
    for (const instance of data.instances[spec.objectTypeId]) {
      rows.push(spec.columns.map((column) => {
        const value = instance.values[column.propertyId];
        return value === undefined ? null : value;
      }));
    }
    return { name: spec.name, objectTypeId: spec.objectTypeId, rows };
  });
}

// ---------------------------------------------------------------------------
// 5. 最小确定性 XLSX 写入（ZIP store + OOXML inlineStr；零依赖）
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
  for (const byte of buffer) {
    value = CRC_TABLE[(value ^ byte) & 0xFF] ^ (value >>> 8);
  }
  return (value ^ 0xFFFFFFFF) >>> 0;
}

function zipStore(entries) {
  const chunks = [];
  const central = [];
  let offset = 0;
  const dosTime = 0;
  const dosDate = ((2026 - 1980) << 9) | (12 << 5) | 2;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'ascii');
    const data = entry.data;
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034B50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, name, data);

    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014B50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(0, 8);
    header.writeUInt16LE(0, 10);
    header.writeUInt16LE(dosTime, 12);
    header.writeUInt16LE(dosDate, 14);
    header.writeUInt32LE(crc, 16);
    header.writeUInt32LE(data.length, 20);
    header.writeUInt32LE(data.length, 24);
    header.writeUInt16LE(name.length, 28);
    header.writeUInt16LE(0, 30);
    header.writeUInt16LE(0, 32);
    header.writeUInt16LE(0, 34);
    header.writeUInt16LE(0, 36);
    header.writeUInt32LE(0, 38);
    header.writeUInt32LE(offset, 42);
    central.push(header, name);

    offset += local.length + name.length + data.length;
  }

  const centralBuffer = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054B50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuffer.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...chunks, centralBuffer, end]);
}

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PACKAGE_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function columnName(index) {
  let value = index + 1;
  let name = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    value = Math.floor((value - 1) / 26);
  }
  return name;
}

function cellXml(ref, value, styleId) {
  if (value === null || value === undefined || value === '') return '';
  const style = styleId ? ` s="${styleId}"` : '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`非有限数字：${value}`);
    return `<c r="${ref}"${style}><v>${value}</v></c>`;
  }
  return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

function sheetXml(rows) {
  const columnCount = Math.max(...rows.map((row) => row.length));
  const rowCount = rows.length;
  const dimension = `A1:${columnName(columnCount - 1)}${rowCount}`;
  const cols = columnCount
    ? `<cols>${Array.from({ length: columnCount }, (_, index) => `<col min="${index + 1}" max="${index + 1}" width="18" customWidth="1"/>`).join('')}</cols>`
    : '';
  const body = rows.map((row, rowIndex) => {
    const cells = row.map((value, columnIndex) => {
      const ref = `${columnName(columnIndex)}${rowIndex + 1}`;
      return cellXml(ref, value, rowIndex === 0 ? 1 : 0);
    }).join('');
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  }).join('');

  return `${XML_HEADER}<worksheet xmlns="${NS_MAIN}"><dimension ref="${dimension}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${body}</sheetData></worksheet>`;
}

const STYLES_XML = `${XML_HEADER}<styleSheet xmlns="${NS_MAIN}">`
  + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
  + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDDEBF7"/><bgColor indexed="64"/></patternFill></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>'
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
  + '</styleSheet>';

function buildXlsx(sheets) {
  const entries = [];
  const sheetOverrides = sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('');

  entries.push({
    name: '[Content_Types].xml',
    data: Buffer.from(`${XML_HEADER}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheetOverrides}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`, 'utf8'),
  });
  entries.push({
    name: '_rels/.rels',
    data: Buffer.from(`${XML_HEADER}<Relationships xmlns="${NS_PACKAGE_REL}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`, 'utf8'),
  });
  entries.push({
    name: 'docProps/app.xml',
    data: Buffer.from(`${XML_HEADER}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>demo-seed</Application><DocSecurity>0</DocSecurity><ScaleCrop>false</ScaleCrop><HeadingPairs><vt:vector xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes" size="2" baseType="variant"><vt:variant><vt:lpstr>工作表</vt:lpstr></vt:variant><vt:variant><vt:i4>${sheets.length}</vt:i4></vt:variant></vt:vector></HeadingPairs></Properties>`, 'utf8'),
  });
  entries.push({
    name: 'docProps/core.xml',
    data: Buffer.from(`${XML_HEADER}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${escapeXml(PACK_ID)} 样例数据</dc:title><dc:creator>demo-seed</dc:creator><cp:lastModifiedBy>demo-seed</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">2026-12-02T00:00:00Z</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">2026-12-02T00:00:00Z</dcterms:modified></cp:coreProperties>`, 'utf8'),
  });

  const sheetEntries = sheets.map((sheet, index) => `<sheet name="${escapeXml(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('');
  entries.push({
    name: 'xl/workbook.xml',
    data: Buffer.from(`${XML_HEADER}<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheetEntries}</sheets></workbook>`, 'utf8'),
  });

  const workbookRels = sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('');
  entries.push({
    name: 'xl/_rels/workbook.xml.rels',
    data: Buffer.from(`${XML_HEADER}<Relationships xmlns="${NS_PACKAGE_REL}">${workbookRels}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`, 'utf8'),
  });
  entries.push({ name: 'xl/styles.xml', data: Buffer.from(STYLES_XML, 'utf8') });

  sheets.forEach((sheet, index) => {
    entries.push({
      name: `xl/worksheets/sheet${index + 1}.xml`,
      data: Buffer.from(sheetXml(sheet.rows), 'utf8'),
    });
  });

  return zipStore(entries);
}

// ---------------------------------------------------------------------------
// 6. manifest + 入口
// ---------------------------------------------------------------------------

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function buildManifest(data, xlsxBuffer, seedBuffer) {
  return {
    manifestVersion: '1.1',
    manifestScope: 'data-pack',
    pack: {
      packId: PACK_ID,
      packVersion: '1.1.0',
      packDate: PACK_DATE,
      seeded: true,
      workspaceId: WORKSPACE_ID,
      modelId: MODEL_ID,
      modelVersion: MODEL_VERSION,
      sourceSpec: SOURCE_SPEC,
      sourceSpecVersion: SOURCE_SPEC_VERSION,
    },
    generatedAt: PACK_GENERATED_AT,
    generatedAtKind: 'fixed-pack-timestamp',
    generator: {
      path: 'tools/demo-seed/generate.mjs',
      version: GENERATOR_VERSION,
      deterministic: true,
      randomSources: 'none',
    },
    files: [
      { path: XLSX_NAME, bytes: xlsxBuffer.length, sha256: sha256(xlsxBuffer) },
      { path: SEED_NAME, bytes: seedBuffer.length, sha256: sha256(seedBuffer) },
    ],
    counts: data.counts,
    businessKey: {
      specSection: '§4.9',
      canonicalField: 'canonicalBusinessKey',
      hashField: 'businessKeyHash',
      instanceCount: data.counts.instances,
      note: '加载器按 canonicalBusinessKey 查找/创建 kernel ID 并写 id-map；不得把 seedObjectId 当内核 ID。',
    },
    mappingCoverage: data.mappingCoverage,
    specCorrections: data.specCorrections,
    notes: [
      '规格 v1.1.1：C1 接受 WH-SH-01 修正，C2 PO-2026-1201 改为部分到货；本包已重新生成。',
      '本文件是数据包 manifest（manifestScope=data-pack），不是 seed 运行后的模型 digest manifest；运行期 revision/digest 由 demo-seed 脚本另行生成。',
      'manifest 不包含自身 sha256；xlsx 与 seed.json 的 sha256 用于 verify 与 seed 幂等键。',
      '生成时间固定，不使用运行时钟；两次生成字节一致。',
      '本数据包只生成文件，不写数据库、不调 API、不发布模型。',
    ],
  };
}

export function buildPack() {
  const data = buildSeedData();
  const sheets = buildSheets(data);

  const expectedRows = {
    'object-poc-material': 24,
    'object-poc-inventory': 48,
    'object-poc-warehouse': 2,
    'object-poc-supplier': 8,
    'object-poc-purchase-order': 8,
    'object-poc-purchase-order-line': 24,
    'object-poc-bom': 32,
  };
  for (const sheet of sheets) {
    const expected = expectedRows[sheet.objectTypeId];
    if (sheet.rows.length !== expected + 1) {
      throw new Error(`${sheet.name} 行数 ${sheet.rows.length} 与期望 ${expected + 1} 不一致`);
    }
  }

  const xlsxBuffer = buildXlsx(sheets);
  const seedBuffer = Buffer.from(`${JSON.stringify(data, null, 2)}\n`, 'utf8');
  const manifest = buildManifest(data, xlsxBuffer, seedBuffer);
  const manifestBuffer = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  return {
    data,
    manifest,
    sheets,
    files: [
      { name: XLSX_NAME, data: xlsxBuffer },
      { name: SEED_NAME, data: seedBuffer },
      { name: MANIFEST_NAME, data: manifestBuffer },
    ],
  };
}

async function main() {
  const args = process.argv.slice(2);
  const outIndex = args.indexOf('--out');
  const outDir = outIndex >= 0 ? resolve(process.cwd(), args[outIndex + 1]) : DEFAULT_OUT;
  const asJson = args.includes('--json');

  const pack = buildPack();
  await mkdir(outDir, { recursive: true });
  for (const file of pack.files) {
    await writeFile(join(outDir, file.name), file.data);
  }

  const summary = {
    outDir,
    packId: PACK_ID,
    generatedAt: PACK_GENERATED_AT,
    files: pack.files.map((file) => ({
      name: file.name,
      bytes: file.data.length,
      sha256: sha256(file.data),
    })),
    counts: pack.data.counts,
  };

  if (asJson) {
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    return;
  }

  process.stdout.write(`pack=${PACK_ID} out=${outDir}\n`);
  for (const file of summary.files) {
    process.stdout.write(`${file.sha256}  ${String(file.bytes).padStart(7)}  ${file.name}\n`);
  }
  process.stdout.write(`instances=${pack.data.counts.instances} relationships=${pack.data.counts.relationshipInstances} sheets=${pack.data.counts.sheets}\n`);
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`generate failed: ${error?.stack ?? error}\n`);
    process.exitCode = 1;
  });
}
