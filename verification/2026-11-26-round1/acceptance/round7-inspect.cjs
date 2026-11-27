const fs = require('fs');
const path = require('path');
const base = __dirname;

const f5 = JSON.parse(fs.readFileSync(path.join(base, 'f5-transition/result.json'), 'utf8'));
console.log('F5 keys:', Object.keys(f5.steps).join(','));
for (const k of Object.keys(f5.steps)) {
  const s = f5.steps[k];
  const shallow = {};
  for (const [sk, sv] of Object.entries(s)) {
    if (sv && typeof sv === 'object' && !Array.isArray(sv)) {
      shallow[sk] = Object.fromEntries(Object.entries(sv).map(([a, b]) => [a, typeof b === 'object' ? Array.isArray(b) ? `[${b.length}]` : '{...}' : b]));
    } else if (Array.isArray(sv)) {
      shallow[sk] = `[${sv.length}]`;
    } else {
      shallow[sk] = sv;
    }
  }
  console.log('F5', k, JSON.stringify(shallow).slice(0, 1200));
}
console.log('F5 checks:', JSON.stringify(f5.checks));
console.log('F5 verdict:', f5.verdict, 'finished:', f5.finishedAt);

const d = JSON.parse(fs.readFileSync(path.join(base, 'd1d2-app-flow.json'), 'utf8'));
console.log('D1D2 summary:', JSON.stringify(d.summary));
for (const s of d.steps) {
  console.log('D1D2 step:', s.path, s.method || '', s.status, 'bodyLen', (s.body || '').length);
  const body = s.body || '';
  const matches = body.match(/"status":"[^"]+"|"errorCode":(?:null|"[^"]+")|"executionId":"[^"]+"|"event":"[^"]+"/g) || [];
  console.log('  ', matches.slice(-16).join(' | '));
}

const dev = JSON.parse(fs.readFileSync(path.join(base, 'ai-published-device-list.json'), 'utf8'));
console.log('device verdict:', dev.verdict, 'rows:', dev.rows.length, 'source:', JSON.stringify(dev.source));
