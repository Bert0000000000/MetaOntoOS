import fs from 'node:fs';
const s = fs.readFileSync('backend/src/app.ts', 'utf8');
const key = process.argv[2];
const span = Number(process.argv[3] ?? 1600);
let i = s.indexOf(key);
if (i < 0) { console.log('NOT FOUND'); process.exit(1); }
console.log(s.slice(Math.max(0, i - 400), i + span));
