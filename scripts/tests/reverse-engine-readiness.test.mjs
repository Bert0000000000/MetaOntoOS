import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
function check(extra={}) {
 return spawnSync(process.execPath,['backend/node_modules/tsx/dist/cli.mjs','--tsconfig','backend/tsconfig.json','backend/scripts/check-reverse-engine.ts'],{cwd:root,env:{...process.env,...extra},encoding:'utf8',timeout:20000,windowsHide:true});
}
test('release readiness runs the real engine with a local fixture without model credentials',()=>{
 const result=check();
 assert.equal(result.status,0,result.stderr||result.error?.message);
 assert.match(result.stdout,/Reverse ontology engine ready/);
});
test('release readiness fails if the configured Python executable is unavailable',()=>{
 const result=check({METAONTOOS_ENGINE_PYTHON:'missing-ontology-python-executable'});
 assert.notEqual(result.status,0);
 assert.match(result.stderr,/ENGINE_UNAVAILABLE/);
});
