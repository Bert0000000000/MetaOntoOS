import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {view} from './application-fixtures.mjs';
const require=createRequire(import.meta.url),build=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url))('esbuild').buildSync;
test('formal application detail exposes pinned diff and separate human decisions without claiming pending success',()=>{
 const result=build({stdin:{contents:"export {ProposalDetail,proposalDefinitions} from './features/application/AppPage.tsx';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const module={exports:{}};compileFunction(result.outputFiles[0].text,['require','module','exports'])(require,module,module.exports);
 const html=renderToStaticMarkup(React.createElement(module.exports.ProposalDetail,{definitions:{fields:{review:'固定复核状态',amount:'金额',payment:'付款',id:'编号'},preconditions:[]},state:{id:view.proposal.id,view,busy:false,unknown:false,error:null},onConfirm(){},onExecute(){},onRefresh(){}}));
 for(const text of ['待人工确认','人工确认当前提案','显式执行已确认提案','确认组','before','after',view.proposal.digest])assert.ok(html.includes(text),text);
 assert.match(html,/disabled=""[^>]*>显式执行已确认提案/);
 assert.equal(html.includes('执行成功'),false);
 assert.ok(html.includes('固定复核状态'));assert.ok(html.includes('变更前'));assert.ok(html.includes('变更后'));assert.ok(html.includes('技术证据'));
 const model={working:{objects:[{id:'orders',properties:[{id:'review',name:'草稿新名字'}]}]},releases:[{objectId:'orders',version:'1.0',publication:'formal',snapshot:{objects:[{id:'orders',properties:[{id:'review',name:'固定正式名称'}]}],actions:[{id:'review',execution:{preconditions:[]}}]}}]};
 assert.equal(module.exports.proposalDefinitions(model,view.proposal.request).fields.review,'固定正式名称');assert.equal(module.exports.proposalDefinitions(model,{...view.proposal.request,version:'9.0'}),undefined);
});
test('query result headers use business names and empty aggregates stay hidden',()=>{
 const result=build({stdin:{contents:"export {fieldHeaderName,sumsText} from './features/application/AppPage.tsx';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const module={exports:{}};compileFunction(result.outputFiles[0].text,['require','module','exports'])(require,module,module.exports);
 assert.equal(module.exports.fieldHeaderName({id:'engine_bd95bca9',name:'订单编号'}),'订单编号');
 assert.equal(module.exports.fieldHeaderName({id:'engine_bd95bca9'}),'engine_bd95bca9');
 assert.equal(module.exports.sumsText({}),'');assert.equal(module.exports.sumsText(undefined),'');
 assert.equal(module.exports.sumsText({amount:'220001'}),'精确合计：amount=220001');
});
test('expiry disables actionable proposals but never replaces a succeeded or failed receipt',async t=>{
 const result=build({stdin:{contents:"export {ProposalDetail} from './features/application/AppPage.tsx';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const module={exports:{}};compileFunction(result.outputFiles[0].text,['require','module','exports'])(require,module,module.exports);
 const past='2000-01-01T00:00:00Z',future='2099-01-01T00:00:00Z';
 for(const [status,proposalExpiry,confirmationExpiry]of [['pending',past,null],['confirmed',past,future],['confirmed',future,past],['succeeded',past,past],['failed',past,past]])await t.test(`${status}: proposal ${proposalExpiry===past?'past':'future'}, confirmation ${confirmationExpiry===past?'past':'future/absent'}`,()=>{
  const current=structuredClone(view),p=current.proposal,terminal=['succeeded','failed'].includes(status);p.status=status;p.expiresAt=proposalExpiry;p.revision=status==='pending'?0:terminal?2:1;
  if(status!=='pending')p.confirmation={accountId:'account',principalId:'human',sessionId:'session',at:'1999-12-31T23:55:00Z',expiresAt:confirmationExpiry,digest:p.digest};
  current.eligibility={...current.eligibility,canConfirm:status==='pending',canExecute:status==='confirmed',code:terminal?'APPLICATION_TERMINAL':'HUMAN_CONFIRMATION_REQUIRED'};
  if(terminal){p.result={executionId:'55555555-5555-4555-8555-555555555555',finishedAt:'1999-12-31T23:59:00Z',errorCode:status==='failed'?'APPLICATION_TARGETS_STALE':null,changes:status==='failed'?[]:p.targets.map(target=>({businessIdentityKey:target.businessIdentityKey,revision:target.revision+1,values:target.after,updatedAt:'1999-12-31T23:59:00Z'}))};current.audit.push({...current.audit[0],id:'33333333-3333-4333-8333-333333333333',event:status,result:p.result,errorCode:p.result.errorCode});}
  const before=JSON.stringify(current),html=renderToStaticMarkup(React.createElement(module.exports.ProposalDetail,{definitions:{fields:{review:'复核状态',id:'编号'},preconditions:[]},state:{id:p.id,view:current,busy:false,unknown:false,error:null},onConfirm(){},onExecute(){},onRefresh(){}}));
  const label=/data-testid="application-proposal-status">([^<]*)</.exec(html)?.[1];assert.equal(label,terminal?status==='succeeded'?'执行成功（持久化回执）':'执行失败（持久化回执）':'已过期，需重新发起提案');
  assert.match(html,/data-testid="application-confirm" disabled=""/);assert.match(html,/data-testid="application-execute" disabled=""/);assert.equal(JSON.stringify(current),before,'render must not rewrite persisted TTL/result/audit');
  if(terminal){assert.ok(html.includes('data-testid="application-receipt"'));assert.ok(html.includes(p.result.executionId));assert.ok(html.includes('不可变审计'));assert.equal(html.includes('已过期，需重新发起提案'),false);}
 });
});
test('an expired confirmed snapshot cannot suggest reproposal while execution is unknown or in flight',async t=>{
 const result=build({stdin:{contents:"export {ProposalDetail} from './features/application/AppPage.tsx';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});const module={exports:{}};compileFunction(result.outputFiles[0].text,['require','module','exports'])(require,module,module.exports);
 for(const unknown of [true,false])await t.test(unknown?'unknown until readback':'in flight',()=>{
  const current=structuredClone(view),p=current.proposal;p.status='confirmed';p.revision=1;p.expiresAt='2000-01-01T00:00:00Z';p.confirmation={accountId:'account',principalId:'human',sessionId:'session',at:'1999-12-31T23:55:00Z',expiresAt:p.expiresAt,digest:p.digest};current.eligibility={...current.eligibility,canConfirm:false,canExecute:true};
  const html=renderToStaticMarkup(React.createElement(module.exports.ProposalDetail,{definitions:{fields:{review:'复核状态',id:'编号'},preconditions:[]},state:{id:p.id,view:current,busy:!unknown,unknown,error:unknown?Object.assign(Error('unknown'),{code:'APPLICATION_COMMIT_UNKNOWN'}):null},onConfirm(){},onExecute(){},onRefresh(){}}));
  assert.equal(html.includes('已过期，需重新发起提案'),false);assert.match(html,/data-testid="application-confirm" disabled=""/);assert.match(html,/data-testid="application-execute" disabled=""/);
  assert.equal(/data-testid="application-proposal-status">([^<]*)</.exec(html)?.[1],unknown?'执行结果未知，请先读取提案与回执':'当前操作处理中，请等待读取结果');
 });
});
