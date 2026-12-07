import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const target = fileURLToPath(new URL('../../findings.json', import.meta.url));
const findings = JSON.parse(readFileSync(target, 'utf8'));
const pub12 = findings.find((f) => f.id === 'PUB-12');
const evidenceSuffix = '；alpn_h2.txt：仅提供 h2 时服务端返回 tlsv1 alert no application protocol（alert 120），确认未启用 h2。';
if (!pub12.evidence.includes('alpn_h2.txt')) pub12.evidence += evidenceSuffix;
pub12.evidence = pub12.evidence.replace('）。；alpn_h2', '）；alpn_h2');
const commandSuffix = '; openssl s_client -connect 192.144.136.178:443 -servername 192.144.136.178 -alpn h2 -brief </dev/null 2>&1 | findstr /I "alert ALPN"';
if (!pub12.command.includes('-alpn h2')) pub12.command += commandSuffix;
writeFileSync(target, JSON.stringify(findings, null, 2) + '\n');
const check = JSON.parse(readFileSync(target, 'utf8'));
console.log('ok count=' + check.length + ' pub12=' + check.find((f) => f.id === 'PUB-12').evidence.slice(-100));
