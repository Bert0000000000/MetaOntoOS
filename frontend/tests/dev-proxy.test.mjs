import { test } from 'node:test';
import assert from 'node:assert/strict';
const impl=await import('../apps/website/dev/preview-proxy.ts').catch(()=>({}));
test('only the exact development page origin is mapped to the local platform origin',()=>{
  assert.equal(typeof impl.previewOrigin,'function','same-origin development proxy guard is missing');
  assert.equal(impl.previewOrigin({host:'127.0.0.1:5174',origin:'http://127.0.0.1:5174'}),'http://127.0.0.1:3101');
  assert.equal(impl.previewOrigin({host:'127.0.0.1:5174',origin:'http://127.0.0.1:5999'}),'http://127.0.0.1:5999');
  assert.equal(impl.previewOrigin({host:'127.0.0.1:5174',origin:'http://outside.test'}),'http://outside.test');
  assert.equal(impl.previewOrigin({host:'127.0.0.1:5174'}),undefined);
  assert.equal(impl.previewOrigin({host:'outside.test',origin:'http://outside.test'}),'http://outside.test');
});
test('isolated worktree proxy maps only its configured loopback origin and rejects remote targets',()=>{
  const pair={developmentPort:5175,platformOrigin:'http://127.0.0.1:3103'};
  assert.equal(impl.previewOrigin({host:'127.0.0.1:5175',origin:'http://127.0.0.1:5175'},pair),'http://127.0.0.1:3103');
  assert.equal(impl.previewOrigin({host:'127.0.0.1:5175',origin:'http://127.0.0.1:5174'},pair),'http://127.0.0.1:5174');
  assert.equal(impl.previewOrigin({host:'127.0.0.1:5175'},pair),undefined);
  assert.throws(()=>impl.previewOrigin({host:'127.0.0.1:5175',origin:'http://127.0.0.1:5175'},{...pair,platformOrigin:'https://remote.test'}));
});
