import test from 'node:test';
import assert from 'node:assert/strict';
import {createFixture,expectedDescendants,summarizeEvidence} from './fixture.mjs';

test('fixture is deterministic, separates two workspaces and model versions, and uses scoped identities',()=>{
 const f=createFixture({size:6});assert.deepEqual(f,createFixture({size:6}));
 assert.equal(f.models.length,4);assert.equal(new Set(f.entities.map(e=>e.key)).size,f.entities.length);
 assert.equal(f.models.filter(m=>m.state==='published').length,2);
 for(const r of f.relations){const a=f.entities.find(e=>e.key===r.from),b=f.entities.find(e=>e.key===r.to);assert.ok(a&&b);assert.equal(a.workspace,r.workspace);assert.equal(b.version,r.version);}
 for(const r of f.supplies)for(const k of ['supplier','material','product'])assert.ok(f.entities.some(e=>e.key===r[k]));
});
test('independent traversal oracle enforces hidden intermediate nodes and depth, scope and versions',()=>{
 const f=createFixture({size:6}),start='g0_a:1:product:p0';
 assert.deepEqual(expectedDescendants(f,start,{workspace:'g0_a',version:1,maxDepth:1,publicOnly:true}),['g0_a:1:material:m1','g0_a:1:material:m2','g0_a:1:product:p2']);
 const full=expectedDescendants(f,start,{workspace:'g0_a',version:1,maxDepth:3,publicOnly:false});
 assert.ok(full.includes('g0_a:1:material:m0'));
 const visible=expectedDescendants(f,start,{workspace:'g0_a',version:1,maxDepth:3,publicOnly:true});assert.ok(!visible.includes('g0_a:1:material:m0'));assert.ok(visible.includes('g0_a:1:material:m3'));
 assert.deepEqual(expectedDescendants(f,start,{workspace:'g0_b',version:1,maxDepth:6,publicOnly:false}),[]);
 assert.deepEqual(expectedDescendants(f,start,{workspace:'g0_a',version:2,maxDepth:6,publicOnly:false}),[]);
});
test('missing, partial or duplicate evidence cannot be called a passing G0',()=>{
 const checks=Array.from({length:12},(_,i)=>({id:'V'+(i+1),status:'pass',layer:'native',evidence:{readback:true}}));
 assert.equal(summarizeEvidence({checks}).passed,true);
 assert.equal(summarizeEvidence({checks:checks.slice(1)}).passed,false);
 assert.equal(summarizeEvidence({checks:[...checks,{...checks[0]}]}).passed,false);
 assert.equal(summarizeEvidence({checks:checks.map(c=>c.id==='V7'?{...c,status:'partial'}:c)}).passed,false);
 assert.equal(summarizeEvidence({checks:checks.map(c=>({...c,evidence:undefined}))}).passed,false);
});
test('fixture size and traversal budgets reject invalid or unbounded requests',()=>{
 for(const size of [0,1,1.5,NaN,100001])assert.throws(()=>createFixture({size}));
 const f=createFixture({size:6});for(const maxDepth of [0,7,Infinity])assert.throws(()=>expectedDescendants(f,'g0_a:1:product:p0',{workspace:'g0_a',version:1,maxDepth}));
});
