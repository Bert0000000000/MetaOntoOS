import https from 'node:https';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

const root = process.argv[2];
const outDir = process.argv[3];
const host = '192.144.136.178';

function get(p) {
  return new Promise((resolve) => {
    const req = https.request({ host, port: 443, path: p, method: 'GET', rejectUnauthorized: false, headers: { 'user-agent': 'prod-crosscheck-audit/1.0' } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({ status: res.statusCode, headers: res.headers, body: buf, sha256: createHash('sha256').update(buf).digest('hex'), bytes: buf.length });
      });
    });
    req.setTimeout(20000, () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve({ status: 0, error: e.message, headers: {}, body: Buffer.alloc(0), bytes: 0 }));
    req.end();
  });
}

const html = readFileSync(path.join(root, 'bodies', 'root.body'), 'utf8');
const js = readFileSync(path.join(root, 'bodies', 'asset_website_assets_index_ZJT_bcIJ_js.body'), 'utf8');
const css = readFileSync(path.join(root, 'bodies', 'asset_website_assets_index_BxBpplBm_css.body'), 'utf8');

const refs = new Set();
for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) refs.add(m[1]);
for (const m of js.matchAll(/["'`](\/website\/assets\/[A-Za-z0-9_.\-]+\.(?:js|css))["'`]/g)) refs.add(m[1]);
for (const m of css.matchAll(/url\((['"]?)([^)'"]+)\1\)/g)) refs.add(m[2]);
const list = [...refs].filter((u) => u.startsWith('/')).sort();

const results = [];
for (const u of list) {
  const r = await get(u);
  results.push({ url: u, status: r.status, bytes: r.bytes, sha256: r.sha256, ctype: r.headers['content-type'] ?? '', cache: r.headers['cache-control'] ?? '', etag: r.headers['etag'] ?? '', lastModified: r.headers['last-modified'] ?? '', error: r.error ?? '' });
}

const findings = {
  htmlBytes: Buffer.byteLength(html),
  jsBytes: Buffer.byteLength(js),
  cssBytes: Buffer.byteLength(css),
  refs: list,
  results,
  jsChecks: {
    sourceMappingURL: (js.match(/sourceMappingURL/g) ?? []).length,
    dshBoot: (js.match(/__DSH_BOOT__/g) ?? []).length,
    dshUnderscore: (js.match(/__DSH_/g) ?? []).length,
    authPaths: [...new Set([...js.matchAll(/["'`](\/metaontoos-platform\/[A-Za-z0-9_\-/.]*)["'`]/g)].map((m) => m[1]))],
    authQueryLiterals: [...new Set([...js.matchAll(/["'`](\/metaontoos-platform\/[^"'`]*\?[^"'`]*)["'`]/g)].map((m) => m[1]))],
    revisionLiteral: (js.match(/0fbdaf69f455e48c19239d37bf51dcc15db4dbef/g) ?? []).length,
    sourceMappingComment: /\/\/# sourceMappingURL=/.test(js),
  },
};

writeFileSync(path.join(outDir, 'asset-consistency.json'), JSON.stringify(findings, null, 2));
for (const r of results) console.log(`${r.status}\t${r.bytes}\t${r.ctype}\t${r.url}`);
console.log('---');
console.log(JSON.stringify(findings.jsChecks, null, 2));
