import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const files = execSync('git ls-files "backend/src"', { encoding: 'utf8' }).trim().split('\n').filter(Boolean).filter(f => !/\.test\.|\.spec\./.test(f));
const out = [];
for (const file of files) {
  const lines = readFileSync(file, 'utf8').split('\n');
  let pending = null, current = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/,'');
    const dec = line.match(/@Controller\((?:(['"`])(.*?)\1)?\)/);
    if (dec) { const same = line.slice(line.indexOf('@Controller')).match(/class\s+(\w+)/); if (same) { current = { file, name: same[1], base: dec[2] ?? '', routes: [], line: i + 1 }; out.push(current); } else pending = dec[2] ?? ''; continue; }
    if (pending !== null) {
      const cls = line.match(/class\s+(\w+)/);
      if (cls) { current = { file, name: cls[1], base: pending, routes: [], line: i + 1 }; out.push(current); pending = null; continue; }
    }
    if (!current) continue;
    const route = line.match(/@(Get|Post|Put|Patch|Delete)\((?:(['"`])(.*?)\2)?\)(.*)$/);
    if (route) {
      const method = route[1].toUpperCase();
      const seg = route[3] ?? '';
      const handler = (route[4] || '').match(/\b(\w+)\s*\(/)?.[1] ?? '';
      current.routes.push({ method, path: ('/' + current.base + (seg ? '/' + seg : '')).replace(/\/+/g, '/'), handler, line: i + 1 });
    }
  }
}
writeFileSync('round2/evidence-c/evidence/routes.json', JSON.stringify(out, null, 1));
for (const c of out) {
  console.log(`\n## ${c.name} @ ${c.base} (${c.file} L${c.line}) ${c.routes.length} routes`);
  for (const r of c.routes) console.log(`  ${r.method.padEnd(6)} ${r.path}  [${r.handler}] L${r.line}`);
}



