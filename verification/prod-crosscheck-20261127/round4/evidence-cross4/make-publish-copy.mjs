import { readFileSync, writeFileSync } from 'node:fs';
let c = readFileSync('verification/prod-crosscheck-20261127/round3/evidence-cross/publish-object.mjs', 'utf8');
c = c.replace("const OUT = 'verification/prod-crosscheck-20261127/round3/evidence-cross';", "const OUT = 'verification/prod-crosscheck-20261127/round4/evidence-cross4';")
  .replace("readFileSync(`${OUT}/active-model.json`", "readFileSync('verification/prod-crosscheck-20261127/round3/evidence-cross/active-model.json'")
  .replace("readFileSync(`${OUT}/head-auto23.json`", "readFileSync('verification/prod-crosscheck-20261127/round3/evidence-cross/head-auto23.json'")
  .replace('publish-object.json', 'publish-object-r4.json');
writeFileSync('verification/prod-crosscheck-20261127/round4/evidence-cross4/publish-object-r4.mjs', c);
console.log('copied', c.includes('round4/evidence-cross4'), c.includes('publish-object-r4'));
