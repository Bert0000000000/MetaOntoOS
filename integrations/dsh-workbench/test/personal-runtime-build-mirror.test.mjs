import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as runtime from '../scripts/build-personal-runtime.mjs';

test('default runtime build keeps official Debian source and records its build input',()=>{
 const plan=runtime.personalRuntimeDockerBuild('fixture:1','/owned/context');
 assert.deepEqual(plan,{args:['build','--tag','fixture:1','--target','runtime','/owned/context'],buildOptions:{debianMirror:'http://deb.debian.org/debian'}});
});
test('Tencent build selects only the reviewed mirror as an explicit argument and receipt option',()=>{
 const mirror='http://mirrors.cloud.tencent.com/debian';
 const plan=runtime.personalRuntimeDockerBuild('fixture:1','/owned/context',mirror);
 assert.deepEqual(plan,{args:['build','--tag','fixture:1','--target','runtime','--build-arg','METAONTOOS_DEBIAN_MIRROR='+mirror,'/owned/context'],buildOptions:{debianMirror:mirror}});
});
test('unapproved mirror plans fail without performing a build',()=>{
 for(const mirror of ['http://untrusted.example/debian','http://user:secret@mirrors.cloud.tencent.com/debian','http://mirrors.cloud.tencent.com/debian;id','',null,{}]){
  assert.throws(()=>runtime.personalRuntimeDockerBuild('fixture:1','/owned/context',mirror),/Unsupported Debian mirror/);
 }
});
test('Docker recipe retains the pinned base, default source and signed apt validation',async()=>{
 const source=await readFile(new URL('../personal-runtime/Dockerfile',import.meta.url),'utf8');
 // The pinned base digest lives only in the Dockerfile: read it there instead of duplicating a stale copy in the test.
 const pinned=source.match(/^FROM node:24-bookworm-slim@sha256:([0-9a-f]{64}) AS dependencies$/m);
 assert.ok(pinned,'the dependencies stage must pin node:24-bookworm-slim with a full sha256 digest');
 assert.equal(pinned[1].length,64,'the pinned base digest must be a full sha256 hex digest');
 assert.match(pinned[0],/^FROM node:24-bookworm-slim@sha256:[0-9a-f]{64} AS dependencies$/m);
 assert.match(source,/ARG METAONTOOS_DEBIAN_MIRROR=http:\/\/deb\.debian\.org\/debian/);
 assert.match(source,/case "\$METAONTOOS_DEBIAN_MIRROR" in/);
 assert.doesNotMatch(source,/allow-unauthenticated|trusted=yes|Check-Valid-Until=false/);
});
