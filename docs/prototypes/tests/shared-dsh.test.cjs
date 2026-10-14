const test=require('node:test');
const assert=require('node:assert/strict');
const S=require('../assets/shared-state.js');
let D={};try{D=require('../assets/shared-dsh.js');}catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e;}
const copy=x=>JSON.parse(JSON.stringify(x));
function demo(){const s=S.createDemo();assert.ok(s.dsh,'Shared configuration needs the dsh feature settings');return s;}
const act=(s,action,p={},c={})=>S.dispatch(s,action,p,c);
function reject(s,action,p,c){const before=copy(s),r=act(s,action,p,c);assert.equal(r.ok,false);assert.deepEqual(s,before);return r;}

test('D01 capability defaults are illustrative and do not invent a connected runtime',()=>{
  const s=demo();assert.equal(s.dsh.effective.agentTeams,false);assert.equal(s.dsh.effective.mcp,false);
  assert.equal(s.dsh.runtime.status,'not-connected');assert.equal(s.dsh.runtime.appliedVersion,null);
  assert.equal(D.catalog.length,11);assert.ok(D.catalog.every(x=>x.packages.length&&x.description));
});
test('D02 feature switch saves a draft and application preserves old version without acknowledging runtime',()=>{
  let s=demo();s=act(s,'dsh-save',{id:'webSearch',enabled:false}).state;
  assert.equal(s.dsh.draft.webSearch,false);assert.equal(s.dsh.effective.webSearch,true);
  s=act(s,'dsh-apply').state;assert.equal(s.dsh.effective.webSearch,false);assert.equal(s.dsh.history[0].webSearch,true);
  assert.equal(s.dsh.runtime.status,'not-connected');assert.equal(s.dsh.runtime.appliedVersion,null);
});
test('D03 Team profile replaces direct delegation tools while keeping distinct toggles',()=>{
  let s=demo();s=act(s,'dsh-save',{id:'agentTeams',enabled:true}).state;
  assert.equal(s.dsh.draft.agentTeams,true);assert.equal(s.dsh.draft.subagents,false);
  s=act(s,'dsh-save',{id:'subagents',enabled:true}).state;assert.equal(s.dsh.draft.agentTeams,false);
  assert.equal(s.dsh.draft.subagents,true);assert.equal(s.dsh.effective.agentTeams,false);
});
test('D04 Goal continuation and persistent jobs are independently configurable',()=>{
  let s=demo();s=act(s,'dsh-save',{id:'backgroundJobs',enabled:false}).state;
  assert.equal(s.dsh.draft.goal,true);assert.equal(s.dsh.draft.backgroundJobs,false);
  s=act(s,'dsh-save',{id:'goal',enabled:false}).state;s=act(s,'dsh-save',{id:'backgroundJobs',enabled:true}).state;
  assert.equal(s.dsh.draft.backgroundJobs,true);assert.equal(s.dsh.draft.goal,false);
});
test('D05 unknown keys and nonboolean changes cannot become configuration',()=>{
  const s=demo();reject(s,'dsh-save',{id:'disableAuthorization',enabled:true});reject(s,'dsh-save',{id:'shell',enabled:'true'});
  reject(s,'dsh-save',{id:'mcp',enabled:true,token:'must-not-store'});
  const bad=copy(s);bad.dsh.draft.agentTeams=true;bad.dsh.draft.subagents=true;reject(bad,'dsh-apply');
});
test('D06 feature availability does not grant authority and unsaved drafts do not affect checks',()=>{
  let s=demo();assert.equal(D.check(s.dsh,{id:'webSearch',authorized:true}).allowed,true);
  assert.equal(D.check(s.dsh,{id:'webSearch',authorized:false}).allowed,false);
  s=act(s,'dsh-save',{id:'webSearch',enabled:false}).state;assert.equal(D.check(s.dsh,{id:'webSearch',authorized:true}).allowed,true);
  s=act(s,'dsh-apply').state;assert.equal(D.check(s.dsh,{id:'webSearch',authorized:true}).allowed,false);
});
test('D07 feature edits and failed application preserve other centre settings and permission policies',()=>{
  const s=demo(),settings=copy(s.settings),policies=copy(s.policies);
  const r=act(s,'dsh-save',{id:'shell',enabled:false});assert.deepEqual(r.state.settings,settings);assert.deepEqual(r.state.policies,policies);
  reject(s,'dsh-save',{id:'shell',enabled:false},{role:'viewer'});reject(s,'dsh-save',{id:'shell',enabled:false},{saveFailure:true});
  reject(r.state,'dsh-apply',{}, {applyFailure:true});
});
test('D08 old saved prototype migrates additively and feature proposals preserve unrelated saved draft changes',()=>{
  const old=S.createDemo();delete old.dsh;old.users[1].name='保留旧成员';
  assert.equal(typeof S.normalize,'function');const s=S.normalize(old);assert.equal(s.users[1].name,'保留旧成员');assert.ok(s.dsh);
  let n=act(s,'dsh-save',{id:'webFetch',enabled:false}).state;n=act(n,'dsh-save',{id:'webSearch',enabled:false}).state;
  assert.equal(n.dsh.draft.webFetch,false);assert.equal(n.dsh.draft.webSearch,false);assert.equal(n.dsh.draft.shell,true);
});
