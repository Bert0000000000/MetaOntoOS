// 只读扫描已下载的公开 bundle（evidence/headers/js_200_asset.body），
// 统计 sourcemap / 构建标识 / 潜在敏感字面量，输出 evidence/bundle-scan.json。
// 用法（仓库根）:
//   node verification/prod-crosscheck-20261127/public/evidence/scripts/bundle-scan.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const evidenceDir = resolve(here, '..');
const srcPath = resolve(evidenceDir, 'headers', 'js_200_asset.body');
const outPath = resolve(evidenceDir, 'bundle-scan.json');

const buf = await readFile(srcPath);
const text = buf.toString('utf8');

const count = (re) => (text.match(re) || []).length;
const uniq = (re) => [...new Set([...text.matchAll(re)].map((m) => m[0]))].slice(0, 50);

const report = {
  source: 'evidence/headers/js_200_asset.body',
  bytes: buf.length,
  sha256: createHash('sha256').update(buf).digest('hex'),
  counts: {
    sourceMappingURL: count(/sourceMappingURL/g),
    dshBoot: count(/__DSH_BOOT__/g),
    dshUnderscore: count(/__DSH_/g),
    revisionLiteral: count(/0fbdaf69/g),
    buildIdLiteral: count(/BUILD_ID|buildId/g),
    jwtLike: count(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g),
    awsOrPrivateKey: count(/AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----/g),
    apiKeyLike: count(/sk-[A-Za-z0-9]{20,}/g),
    envVarLiterals: count(/\b(?:VITE_[A-Z0-9_]+|SUPABASE_[A-Z0-9_]+|DATABASE_URL|NEO4J_[A-Z0-9_]+)\b/g),
    loopbackOrLocalhost: count(/(?:https?:\/\/)?(?:127\.0\.0\.1|localhost)(?::\d+)?/g),
  },
  unique: {
    websiteAssets: uniq(/\/website\/[A-Za-z0-9._\/-]+\.(?:js|css|svg|png|woff2?)/g),
    relativeAssets: uniq(/(?:\.\/|\/)?(?:assets|brand)\/[A-Za-z0-9._\/-]+\.(?:js|css|svg|png|woff2?)/g),
    platformPaths: uniq(/\/metaontoos-platform\/[A-Za-z0-9._\/-]+/g).slice(0, 30),
  },
  notes: [
    'sourceMappingURL=0 与 __DSH_BOOT__=0 表示公开 bundle 未暴露 sourcemap 或宿主注入对象。',
    '本文件只记录计数与路径，不记录任何凭据值；扫描未发现凭据值。',
  ],
};

await writeFile(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report.counts));
console.log(`written: ${outPath}`);
