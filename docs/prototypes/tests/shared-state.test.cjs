const test = require('node:test');
const assert = require('node:assert/strict');
let S = {};
try { S = require('../assets/shared-state.js'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
function demo() { assert.equal(typeof S.createDemo, 'function', 'shared state simulator must be implemented'); return S.createDemo(); }
const clone = value => JSON.parse(JSON.stringify(value));
const act = (s, action, p = {}, c = {}) => S.dispatch(s, action, p, c);
const request = extra => ({subjectId:'user-lin',resourceId:'app-crm',action:'read',ownerId:'user-lin',amount:100,...extra});
const decision = (s, extra) => S.evaluate(s, request(extra));
function reject(s, action, p, c) { const before = clone(s), r = act(s,action,p,c); assert.equal(r.ok,false); assert.deepEqual(s,before); return r; }

test('S01 group membership changes current access and deletion cannot leave dangling references', () => {
  let s = demo(); assert.equal(decision(s).decision,'allow');
  s=act(s,'group-save',{id:'group-business',name:'业务团队',memberIds:[],roleIds:['role-reader']}).state;
  assert.equal(decision(s).decision,'deny');
  const r=act(s,'user-save',{name:'新成员',email:'new@example.test',groupIds:['group-business'],roleIds:[]}); assert.equal(r.ok,true); s=r.state;
  assert.ok(s.groups[0].memberIds.includes(r.id)); s=act(s,'user-delete',{id:r.id}).state; assert.ok(!s.groups[0].memberIds.includes(r.id));
  reject(s,'group-delete',{id:'group-review'});
});
test('S02 identity settings draft cannot silently invalidate effective sessions', () => {
  let s=demo(); s=act(s,'identity-save',{method:'enterprise',sessionMinutes:15}).state;
  assert.equal(s.identity.effective.sessionMinutes,120);
  assert.equal(S.checkIdentity(s,{subjectId:'user-lin',sessionAgeMinutes:30}).ok,true);
  s=act(s,'identity-apply').state; assert.equal(S.checkIdentity(s,{subjectId:'user-lin',sessionAgeMinutes:30}).ok,false);
  reject(s,'identity-save',{method:'enterprise',sessionMinutes:0});
});
test('S03 stopped members lose access and the last administrator stays protected', () => {
  let s=demo(); s=act(s,'user-status',{id:'user-lin',status:'disabled'}).state;
  assert.equal(decision(s).decision,'deny'); reject(s,'user-status',{id:'user-admin',status:'disabled'});
  reject(s,'user-delete',{id:'user-admin'}); reject(s,'role-delete',{id:'role-admin'});
});
test('S04 delegated Agent access is the intersection of active execution and human subjects', () => {
  const s=demo(); assert.equal(decision(s,{subjectId:'agent-assistant',delegateId:'user-lin'}).decision,'allow');
  assert.equal(decision(s,{subjectId:'agent-assistant'}).decision,'deny');
  assert.equal(decision(s,{subjectId:'agent-assistant',delegateId:'user-admin',resourceId:'platform',action:'manage'}).decision,'deny');
  const stopped=act(s,'user-status',{id:'user-lin',status:'disabled'}).state; assert.equal(decision(stopped,{subjectId:'agent-assistant',delegateId:'user-lin'}).decision,'deny');
});
test('S05 role drafts do not grant access, application grants it and revocation removes it', () => {
  let s=demo(); assert.equal(decision(s,{action:'write'}).decision,'deny');
  const reader=s.roles.find(r=>r.id==='role-reader');
  s=act(s,'role-save',{id:reader.id,name:reader.name,resourceId:'app-crm',actions:['read','write'],recordScope:'all',hiddenFields:[],effect:'allow'}).state;
  assert.equal(decision(s,{action:'write'}).decision,'deny'); s=act(s,'role-apply',{id:reader.id}).state;
  assert.equal(decision(s,{action:'write'}).decision,'confirm'); s=act(s,'role-status',{id:reader.id,status:'disabled'}).state;
  assert.equal(decision(s).decision,'deny'); reject(s,'role-delete',{id:'role-reader'});
});
test('S06 default deny, explicit deny, record range and field restrictions are distinguishable', () => {
  let s=demo(); assert.equal(decision(s,{resourceId:'object-order'}).decision,'deny');
  assert.equal(decision(s,{resourceId:'object-customer'}).decision,'allow');
  assert.equal(decision(s,{resourceId:'object-customer',ownerId:'someone-else'}).decision,'deny');
  assert.deepEqual(decision(s,{resourceId:'object-customer'}).hiddenFields,['phone']);
  let r=act(s,'role-save',{name:'拒绝 CRM',resourceId:'app-crm',actions:['read'],effect:'deny',recordScope:'all',hiddenFields:[]}); s=act(r.state,'role-apply',{id:r.id}).state;
  s=act(s,'user-save',{id:'user-lin',name:'林知远',email:'lin@example.test',groupIds:['group-business'],roleIds:[r.id]}).state;
  assert.equal(decision(s).decision,'deny');
});
test('S07 business writes require a current execution policy, auto conditions otherwise require application confirmation', () => {
  let s=demo(); assert.equal(decision(s,{subjectId:'user-chen',action:'write',amount:100}).decision,'confirm');
  const p=s.policies[0]; s=act(s,'policy-save',{id:p.id,name:p.name,resourceId:'app-crm',action:'write',mode:'auto',maxAmount:500,confirmGroupId:'group-review',validMinutes:30}).state;
  assert.equal(decision(s,{subjectId:'user-chen',action:'write',amount:100}).decision,'confirm'); s=act(s,'policy-apply',{id:p.id}).state;
  assert.equal(decision(s,{subjectId:'user-chen',action:'write',amount:500}).decision,'allow');
  assert.equal(decision(s,{subjectId:'user-chen',action:'write',amount:501}).decision,'confirm');
  assert.equal(decision(s,{subjectId:'user-chen',action:'write',amount:NaN}).decision,'deny');
});
test('S08 empty confirmation groups cannot grant a confirmation path', () => {
  let s=demo(); s=act(s,'group-save',{id:'group-review',name:'业务核对人',memberIds:[],roleIds:[]}).state;
  assert.equal(decision(s,{subjectId:'user-chen',action:'write'}).decision,'deny');
  reject(s,'policy-save',{name:'无效',resourceId:'app-crm',action:'write',mode:'manual',maxAmount:0,confirmGroupId:'missing',validMinutes:30});
});
test('S09 disabling policy revokes previous requirements and preserves version history and change records', () => {
  let s=demo(); s=act(s,'policy-save',{id:'policy-crm',name:'CRM 写入',resourceId:'app-crm',action:'write',mode:'auto',maxAmount:50,confirmGroupId:'group-review',validMinutes:30}).state;
  s=act(s,'policy-apply',{id:'policy-crm'}).state; assert.equal(s.policies[0].history[0].mode,'manual');
  s=act(s,'policy-status',{id:'policy-crm',status:'disabled'}).state; assert.equal(decision(s,{subjectId:'user-chen',action:'write'}).decision,'deny');
  assert.ok(s.changes.some(e=>e.action==='policy-status'));
});
test('S10 credential material is never accepted into the persisted simulation', () => {
  const s=demo(); reject(s,'credential-save',{name:'真实材料',kind:'api',secret:'must-not-persist',subjectIds:['service-sync'],resourceIds:['source-crm']});
  const r=act(s,'credential-save',{name:'示例引用',kind:'api',fixture:'sample-api',subjectIds:['service-sync'],resourceIds:['source-crm']}); assert.equal(r.ok,true);
  assert.equal(JSON.stringify(r.state).includes('must-not-persist'),false); assert.equal(r.state.credentials.at(-1).fixture,undefined);
});
test('S11 credential availability does not override subject resource restrictions or access authorization', () => {
  const s=demo(); assert.equal(S.credentialCheck(s,{id:'credential-crm',subjectId:'service-sync',resourceId:'source-crm'}).ok,true);
  assert.equal(S.credentialCheck(s,{id:'credential-crm',subjectId:'user-lin',resourceId:'source-crm'}).ok,false);
  assert.equal(S.credentialCheck(s,{id:'credential-crm',subjectId:'service-sync',resourceId:'app-crm'}).ok,false);
  assert.equal(decision(s,{subjectId:'service-sync',resourceId:'source-crm',action:'write'}).decision,'deny');
});
test('S12 referenced credentials block deletion, rotation keeps references and changes need explicit acknowledgement', () => {
  let s=demo(); reject(s,'credential-delete',{id:'credential-crm'});
  s=act(s,'credential-rotate',{id:'credential-crm'}).state; const c=s.credentials[0]; assert.equal(c.version,2); assert.equal(c.history[0].version,1);
  assert.equal(c.consumers[0].acknowledgedVersion,1); assert.equal(c.notifications[0].status,'pending');
  s=act(s,'credential-ack',{id:c.id,consumerId:c.consumers[0].id}).state; assert.equal(s.credentials[0].notifications[0].status,'acknowledged');
  s=act(s,'credential-status',{id:c.id,status:'disabled'}).state; assert.equal(S.credentialCheck(s,{id:c.id,subjectId:'service-sync',resourceId:'source-crm'}).ok,false);
  reject(s,'credential-ack',{id:c.id,consumerId:'missing'});
});
test('S13 public parameter draft has no effect until application and invalid limits cannot be applied', () => {
  let s=demo(); s=act(s,'settings-save',{platformName:'示例新名称',timezone:'Asia/Shanghai',language:'zh-CN',concurrency:6,notification:'in-app'}).state;
  assert.equal(s.settings.effective.platformName,'MetaOntoOS'); s=act(s,'settings-apply').state; assert.equal(s.settings.effective.platformName,'示例新名称'); assert.equal(s.settings.history[0].platformName,'MetaOntoOS');
  reject(s,'settings-save',{platformName:'坏参数',timezone:'Asia/Shanghai',language:'zh-CN',concurrency:-1,notification:'in-app'});
});
test('S14 centre overrides preserve value provenance and global changes do not rewrite professional settings', () => {
  let s=demo(); const overrides=clone(s.settings.overrides);
  s=act(s,'settings-save',{...s.settings.effective,concurrency:8}).state; s=act(s,'settings-apply').state;
  assert.deepEqual(s.settings.overrides,overrides); assert.equal(S.resolveSetting(s,'AI','concurrency').value,3); assert.equal(S.resolveSetting(s,'DATA','concurrency').value,8);
  assert.equal(S.resolveSetting(s,'AI','concurrency').source,'centre'); assert.equal(S.resolveSetting(s,'DATA','concurrency').source,'global');
});
test('S15 save and apply failures are atomic for every configurable object', () => {
  const s=demo(); reject(s,'settings-save',{...s.settings.effective,platformName:'失败'},{saveFailure:true});
  reject(s,'settings-apply',{}, {applyFailure:true}); reject(s,'role-apply',{id:'role-reader'},{applyFailure:true});
  reject(s,'credential-rotate',{id:'credential-crm'},{saveFailure:true});
});
test('S16 viewer cannot mutate and malformed scopes cannot silently grant access', () => {
  const s=demo(); reject(s,'user-status',{id:'user-lin',status:'disabled'},{role:'viewer'});
  reject(s,'role-save',{name:'坏范围',resourceId:'missing',actions:['write'],recordScope:'all',effect:'allow'});
  reject(s,'group-save',{name:'坏关系',memberIds:['missing'],roleIds:[]}); reject(s,'user-save',{name:'无效邮件',email:'bad',groupIds:[],roleIds:[]});
  assert.equal(S.evaluate(s,request({subjectId:'missing'})).decision,'deny'); assert.equal(S.evaluate(s,request({action:'unknown'})).decision,'deny');
});
test('S17 changing one resource grant preserves the role other resource grants', () => {
  const s=demo();const r=act(s,'role-save',{id:'role-reader',name:'业务查看者',resourceId:'app-crm',actions:['read','write'],recordScope:'all',hiddenFields:[],effect:'allow'});
  assert.equal(r.ok,true);const applied=act(r.state,'role-apply',{id:'role-reader'}).state;
  assert.equal(decision(applied,{resourceId:'object-customer'}).decision,'allow');
  assert.deepEqual(decision(applied,{resourceId:'object-customer'}).hiddenFields,['phone']);
});
test('S18 Agent own-record limits are evaluated for the delegated human and cannot expand them', () => {
  const s=demo();const r=decision(s,{subjectId:'agent-assistant',delegateId:'user-lin',resourceId:'object-customer',ownerId:'user-lin'});
  assert.equal(r.decision,'allow');assert.equal(r.scope,'own');assert.deepEqual(r.hiddenFields,['phone']);
  assert.equal(decision(s,{subjectId:'agent-assistant',delegateId:'user-lin',resourceId:'object-customer',ownerId:'user-wang'}).decision,'deny');
});
