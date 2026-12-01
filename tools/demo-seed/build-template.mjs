#!/usr/bin/env node
/**
 * 生成 demo seed 的审阅物料：
 *   - demo/seed/business-keys.json：7 对象 businessKey -> kernel ID 映射（含 146 条唯一性断言）
 *   - demo/seed/demo-model-1.0.template.json：7 对象/7 关系/属性/绑定/动作/流程/语义/7 release fixture
 *
 * 用法：
 *   node tools/demo-seed/build-template.mjs            # 写入
 *   node tools/demo-seed/build-template.mjs --check    # 只比对，不写；不一致退出 1
 *   node tools/demo-seed/build-template.mjs --json     # 输出 JSON 摘要
 *
 * 只读文件、不联网、不写数据库。
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import {
  BUSINESS_KEYS_PATH,
  ID_MAP_PATH,
  PACK_MANIFEST_PATH,
  SEED_PATH,
  TEMPLATE_PATH,
  XLSX_PATH,
  buildBusinessKeyReport,
  buildIdMap,
  buildTemplate,
  canonicalDigest,
  readPackManifest,
  readSeed,
  sha256File,
  projectModel,
} from './lib/seed-spec.mjs';

const argv = process.argv.slice(2);
const has = (name) => argv.includes(`--${name}`);
const arg = (name, fallback = '') => {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
};

function fail(message, code = 1) {
  console.error(`[build-template] ${message}`);
  process.exit(code);
}

export function buildArtifacts({ seedPath = SEED_PATH, manifestPath = PACK_MANIFEST_PATH, xlsxPath = XLSX_PATH } = {}) {
  const seed = readSeed(seedPath);
  const manifest = readPackManifest(manifestPath);
  const actual = { seed: sha256File(seedPath), xlsx: sha256File(xlsxPath) };
  const declared = {
    seed: manifest.files?.find((file) => file.path === 'seed.json')?.sha256,
    xlsx: manifest.files?.find((file) => file.path?.endsWith('.xlsx'))?.sha256,
  };
  if (declared.seed !== actual.seed) throw new Error(`seed.json sha256 与 manifest 不一致：${actual.seed} != ${declared.seed}`);
  if (declared.xlsx !== actual.xlsx) throw new Error(`xlsx sha256 与 manifest 不一致：${actual.xlsx} != ${declared.xlsx}`);

  const businessKeys = buildBusinessKeyReport(seed);
  const idMap = buildIdMap(seed);
  const template = buildTemplate(seed, manifest);
  const definition = projectModel(template.model);
  return {
    seed,
    manifest,
    businessKeys,
    idMap,
    template,
    definition,
    digests: {
      businessKeys: canonicalDigest(businessKeys),
      idMap: canonicalDigest(idMap),
      template: canonicalDigest(template),
      modelDefinition: canonicalDigest(definition),
      seedFile: actual.seed,
      xlsxFile: actual.xlsx,
    },
  };
}

function render(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function checkFile(path, next) {
  let current = null;
  try { current = readFileSync(path, 'utf8'); } catch { current = null; }
  if (current === next) return { path, status: 'unchanged' };
  return { path, status: current === null ? 'missing' : 'differs' };
}

function main() {
  let artifacts;
  try {
    artifacts = buildArtifacts({
      seedPath: resolve(arg('seed', SEED_PATH)),
      manifestPath: resolve(arg('manifest', PACK_MANIFEST_PATH)),
      xlsxPath: resolve(arg('xlsx', XLSX_PATH)),
    });
  } catch (error) {
    fail(error?.message ?? String(error));
  }

  const businessKeysText = render(artifacts.businessKeys);
  const idMapText = render(artifacts.idMap);
  const templateText = render(artifacts.template);
  const summary = {
    ok: true,
    check: has('check'),
    workspaceId: artifacts.template.seed.workspaceId,
    modelId: artifacts.template.seed.modelId,
    version: artifacts.template.seed.version,
    counts: {
      objects: artifacts.definition.objectTypes.length,
      relations: artifacts.definition.relationTypes.length,
      bindings: artifacts.template.model.working.bindings.length,
      actions: artifacts.template.model.working.actions.length,
      flows: artifacts.template.model.working.flows.length,
      releases: artifacts.template.model.releases.length,
      idMapEntries: artifacts.idMap.count,
      applications: artifacts.template.applications.length,
      services: artifacts.template.services.length,
      instances: artifacts.template.seed.instanceCounts,
      relationshipInstances: artifacts.template.seed.relationInstanceCount,
    },
    digests: artifacts.digests,
    files: {},
  };

  if (has('check')) {
    const results = [
      checkFile(BUSINESS_KEYS_PATH, businessKeysText),
      checkFile(ID_MAP_PATH, idMapText),
      checkFile(TEMPLATE_PATH, templateText),
    ];
    summary.files = Object.fromEntries(results.map((result) => [result.path, result.status]));
    if (results.some((result) => result.status !== 'unchanged')) {
      console.error(`[build-template] 生成物与现有文件不一致：${results.filter((r) => r.status !== 'unchanged').map((r) => `${r.path}=${r.status}`).join(', ')}`);
      process.exitCode = 1;
    }
  } else {
    writeFileSync(BUSINESS_KEYS_PATH, businessKeysText, 'utf8');
    writeFileSync(ID_MAP_PATH, idMapText, 'utf8');
    writeFileSync(TEMPLATE_PATH, templateText, 'utf8');
    summary.files = { [BUSINESS_KEYS_PATH]: 'written', [ID_MAP_PATH]: 'written', [TEMPLATE_PATH]: 'written' };
  }

  if (has('json')) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(`[build-template] ${summary.check ? '检查' : '写入'}完成 ${summary.workspaceId}@${summary.version}`);
    console.log(`  对象 ${summary.counts.objects} / 关系 ${summary.counts.relations} / 绑定 ${summary.counts.bindings} / 动作 ${summary.counts.actions} / 流程 ${summary.counts.flows} / release ${summary.counts.releases}`);
    console.log(`  应用 ${summary.counts.applications} / 服务 ${summary.counts.services} / 实例 ${Object.values(summary.counts.instances).reduce((sum, value) => sum + value, 0)} / 关系实例 ${summary.counts.relationshipInstances}`);
    console.log(`  modelDefinition sha256 ${summary.digests.modelDefinition}`);
    for (const [path, status] of Object.entries(summary.files)) console.log(`  ${status.padEnd(10)} ${path}`);
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) main();
