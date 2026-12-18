import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {explicitCiOntologyKernel} from '../verification/personal-runtime/ci-runtime-config.mjs';

test('CI personal runtime requires an explicit isolated Neo4j fixture',()=>{
  for(const candidate of [{},{origin:'http://127.0.0.1:56643',password:''},{origin:'http://127.0.0.1:56643',password:'short'}]){
    assert.throws(()=>explicitCiOntologyKernel(candidate),/Explicit disposable CI Neo4j fixture configuration is required/);
  }
  for(const origin of ['http://127.0.0.1:56422','http://10.0.0.5:56643','http://127.0.0.1:56643/path','http://u:p@127.0.0.1:56643','not-a-url']){
    assert.throws(()=>explicitCiOntologyKernel({origin,password:'metaontoos_ci_ephemeral'}),/CI Neo4j fixture (origin is invalid|must use the isolated loopback HTTP test endpoint)/);
  }
  assert.deepEqual(explicitCiOntologyKernel({origin:'http://127.0.0.1:56643',password:'metaontoos_ci_ephemeral'}),{
    provider:'neo4j',origin:'http://127.0.0.1:56643',username:'neo4j',password:'metaontoos_ci_ephemeral',namespace:'metaontoos_ci_personal',
  });
});

test('platform CI provisions the isolated graph and passes it only to the explicit fixture seam',()=>{
  const workflow=readFileSync(new URL('../../../.github/workflows/ci.yml',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  const job=(name,next)=>{const start=workflow.indexOf(`\n  ${name}:\n`);const end=workflow.indexOf(`\n  ${next}:\n`,start);assert.ok(start>=0&&end>start,`extract ${name}`);return workflow.slice(start,end);};
  const platform=job('platform-browser','quality-gate').replace(/^\s*#.*\n/gm,'');
  const source=job('source','prototype-browser');
  assert.doesNotMatch(source,/neo4j:/,'the schema job must not pay for an unused graph service');
  assert.match(platform,/services:\n[\s\S]*?\n      neo4j:\n        image: neo4j:2026\.10\.0@sha256:[a-f0-9]{64}\n/);
  assert.match(platform,/\n          NEO4J_AUTH: neo4j\/metaontoos_ci_ephemeral\n/);
  assert.match(platform,/\n        ports: \['56643:7474'\]\n/);
  assert.match(platform,/\n          METAONTOOS_CI_NEO4J_ORIGIN: http:\/\/127\.0\.0\.1:56643\n/);
  assert.match(platform,/\n          METAONTOOS_CI_NEO4J_PASSWORD: metaontoos_ci_ephemeral\n/);
  const verifier=readFileSync(new URL('../../../backend/scripts/verify-personal-runtime.ts',import.meta.url),'utf8');
  assert.match(verifier,/ci\?explicitCiOntologyKernel\(\{origin:process\.env\.METAONTOOS_CI_NEO4J_ORIGIN,password:process\.env\.METAONTOOS_CI_NEO4J_PASSWORD\}\)/);
  assert.match(verifier,/\.\.\.\(ciOntologyKernel\?\{ontologyKernel:ciOntologyKernel\}:\{\}\)/);
});
