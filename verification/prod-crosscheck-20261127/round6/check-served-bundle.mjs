// Read-only: locate the client bundle the dev server is serving and check whether the AI-area fix is in it.
import { readdirSync, statSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology';
const LOC = join(ROOT, 'integrations/dsh-workbench/.local');
const NEEDLES = ['delete("area")', 'aiAreaFromWorkbenchSearch', 'aiAreaForWorkbenchPath', 'initialAiArea', 'metaontoos-center-ONTO'];
const CAND = [];

function probe(p) {
  if (!existsSync(p)) return;
  const st = statSync(p);
  if (!st.isFile() || st.size < 10000) return;
  let text;
  try { text = readFileSync(p, 'utf8'); } catch { return; }
  if (!text.includes('metaontoos-center-ONTO')) return;
  CAND.push({
    path: p.replace(ROOT + '/', ''),
    mtime: st.mtime.toISOString(),
    size: st.size,
    hits: Object.fromEntries(NEEDLES.map(n => [n, text.split(n).length - 1])),
  });
}

// 1) the packaged build
probe(join(ROOT, 'integrations/dsh-workbench/lib/client.js'));

// 2) dev-server build outputs
for (const dir of readdirSync(LOC)) {
  if (!dir.startsWith('development-build')) continue;
  const base = join(LOC, dir);
  for (const rel of ['plugin/client.js', 'client.js']) {
    probe(join(base, rel));
  }
}

CAND.sort((a, b) => a.mtime.localeCompare(b.mtime));
console.log('candidates containing metaontoos-center-ONTO:');
for (const c of CAND) {
  console.log(`- ${c.path}  mtime=${c.mtime}  size=${c.size}`);
  console.log(`    ${JSON.stringify(c.hits)}`);
}
if (!CAND.length) console.log('  (none found)');
