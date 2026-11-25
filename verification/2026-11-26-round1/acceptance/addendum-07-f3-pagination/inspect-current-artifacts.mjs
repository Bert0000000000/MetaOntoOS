import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(name, root), 'utf8'));

const coverage = read('coverage.json');
const findings = read('findings.json');
console.log('coverage summary', JSON.stringify(coverage.summary));
for (const id of ['C7', 'C8', 'F3', 'G3', 'G4']) {
  const item = (coverage.items ?? []).find((entry) => entry.id === id);
  console.log(id, JSON.stringify(item));
}
console.log('findings count', (findings.findings ?? []).length);
for (const id of ['ACC-001', 'ACC-002', 'ACC-004']) {
  const finding = (findings.findings ?? []).find((entry) => entry.id === id);
  console.log(id, JSON.stringify(finding));
}
console.log('blocking', JSON.stringify(findings.blocking ?? findings.summary?.blocking));
