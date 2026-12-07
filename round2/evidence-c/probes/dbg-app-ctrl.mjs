import { readFileSync } from 'node:fs';
const lines = readFileSync('backend/src/app.ts', 'utf8').split('\n').map(l => l.replace(/\r$/, ''));
for (let i = 0; i < lines.length; i++) {
  if (!lines[i].includes('@Controller')) continue;
  const line = lines[i];
  const dec = line.match(/@Controller\((?:(['"`])(.*?)\1)?\)/);
  const same = line.slice(line.indexOf('@Controller')).match(/class\s+(\w+)/);
  console.log(i + 1, JSON.stringify({ dec: dec && dec[2], same: same && same[1], text: line.trim().slice(0, 90) }));
}
