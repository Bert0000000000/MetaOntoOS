import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {view,succeededView,compensatedView} from './application-fixtures.mjs';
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
test('succeeded proposals expose explicit compensation while a compensated receipt is terminal and immutable',()=>{
 const result=build({stdin:{contents:"export {ProposalDetail} from './features/application/AppPage.tsx';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const module={exports:{}};compileFunction(result.outputFiles[0].text,['require','module','exports'])(require,module,module.exports);
 const definitions={fields:{review:'复核状态',id:'编号'},preconditions:[]},render=(current,onCompensate)=>{const before=JSON.stringify(current),html=renderToStaticMarkup(React.createElement(module.exports.ProposalDetail,{definitions,state:{id:current.proposal.id,view:current,busy:false,unknown:false,error:null},onConfirm(){},onExecute(){},onCompensate,onRefresh(){}}));assert.equal(JSON.stringify(current),before);return html;};
 const succeeded=render(succeededView()),actionable=/<button[^>]*data-testid="application-compensate"[^>]*>/.exec(succeeded)[0];
 assert.equal(actionable.includes('disabled'),false);assert.match(succeeded,/显式补偿并回退业务值/);assert.match(succeeded,/data-testid="application-proposal-status">执行成功（持久化回执）</);
 const compensated=compensatedView(),html=render(compensated);
 assert.match(html,/data-testid="application-proposal-status">已补偿（已回退业务值，持久化回执）</);
 assert.match(html,/data-testid="application-compensation-receipt"/);assert.match(html,/持久化补偿回执/);assert.match(html,/已回退 1 条/);assert.ok(html.includes(compensated.proposal.compensation.executionId));assert.equal(/data-testid="application-compensate"/.test(html),false,'a compensated proposal is terminal and cannot be compensated again');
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
test('capability technical codes become actionable guidance with a real shared-config entry',()=>{
 const result=build({stdin:{contents:"export {capabilityGuidance,CapabilityBadge,CapabilityNotice} from './features/application/AppPage.tsx';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const module={exports:{}};compileFunction(result.outputFiles[0].text,['require','module','exports'])(require,module,module.exports);
 const {capabilityGuidance,CapabilityBadge,CapabilityNotice}=module.exports,selection={objectId:'orders',version:'1.0',actionId:'review',flowId:'flow'};
 const capability=(status,code,provider)=>({selection,status,code,humanConfirmationRequired:true,...(provider?{provider}:{})});
 assert.equal(capabilityGuidance(capability('executable','HUMAN_CONFIRMATION_REQUIRED','platform-property-update')).level,'ready');
 const definitionOnly=capabilityGuidance(capability('queryable','APPLICATION_DEFINITION_ONLY'));
 assert.equal(definitionOnly.level,'attention');assert.match(definitionOnly.hint,/尚未注册执行能力/);assert.equal(definitionOnly.title.includes('APPLICATION_'),false);
 const noData=capabilityGuidance(capability('definition-only','APPLICATION_NO_BOUND_DATA'));
 assert.match(noData.title,/尚未绑定可读取的数据/);
 const policy=capability('unavailable','APPLICATION_POLICY_UNAVAILABLE'),guidance=capabilityGuidance(policy);
 assert.equal(guidance.level,'blocked');assert.equal(guidance.center,'SHARED');assert.equal(guidance.code,'APPLICATION_POLICY_UNAVAILABLE');assert.equal(guidance.title.includes('APPLICATION_'),false);assert.match(guidance.hint,/共享配置 · 执行策略/);
 const html=renderToStaticMarkup(React.createElement(CapabilityBadge,{capability:policy}));
 assert.match(html,/执行策略未发布或未覆盖当前动作/);assert.match(html,/共享配置 · 执行策略/);assert.match(html,/<code title="APPLICATION_POLICY_UNAVAILABLE">APPLICATION_POLICY_UNAVAILABLE<\/code>/);assert.match(html,/请从侧边栏进入「共享配置」/);assert.equal(html.includes('无已注册执行能力'),false);
 let opened;const linked=renderToStaticMarkup(React.createElement(CapabilityBadge,{capability:policy,onOpenCenter:center=>{opened=center;}}));
 assert.match(linked,/前往共享配置 · 执行策略/);assert.match(linked,/data-level="blocked"/);assert.match(linked,/data-code="APPLICATION_POLICY_UNAVAILABLE"/);
 const findButton=node=>{if(Array.isArray(node)){for(const child of node){const found=findButton(child);if(found)return found;}return null;}if(!node||!React.isValidElement(node))return null;return node.type==='button'?node:findButton(node.props.children);};
 const entry=findButton(CapabilityNotice({guidance:capabilityGuidance(policy),onOpenCenter:center=>{opened=center;}}));assert.ok(entry);entry.props.onClick();assert.equal(opened,'SHARED');
 assert.equal(capabilityGuidance(undefined).code,'CAPABILITY_PENDING');
});
test('disabled proposal buttons expose a visible reason linked by aria-describedby for each capability state',()=>{
 const result=build({stdin:{contents:"export {ActionBar,PROPOSE_REASON_ID} from './features/application/AppPage.tsx';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const module={exports:{}};compileFunction(result.outputFiles[0].text,['require','module','exports'])(require,module,module.exports);
 const {ActionBar,PROPOSE_REASON_ID}=module.exports,selection={objectId:'orders',version:'1.0',actionId:'review',flowId:'flow'};
 const render=(capability)=>renderToStaticMarkup(React.createElement(ActionBar,{capability,busy:false,onQuery(){},onPropose(){}}));
 const tag=html=>/<button([^>]*data-testid="application-propose"[^>]*)>/.exec(html)[1];
 const executable=render({selection,status:'executable',code:'HUMAN_CONFIRMATION_REQUIRED',humanConfirmationRequired:true,provider:'platform-property-update'});
 assert.equal(tag(executable).includes('disabled'),false);assert.equal(tag(executable).includes('aria-describedby'),false);assert.equal(executable.includes('role="note"'),false);
 const cases=[['queryable','APPLICATION_DEFINITION_ONLY',/尚未注册执行能力/],['definition-only','APPLICATION_NO_BOUND_DATA',/尚未绑定可读取的数据/],['unavailable','APPLICATION_POLICY_UNAVAILABLE',/当前动作未开放执行/]];
 for(const [status,code,reason]of cases){const html=render({selection,status,code,humanConfirmationRequired:true});const attributes=tag(html);assert.match(attributes,/disabled=""/,status);assert.match(attributes,new RegExp(`aria-describedby="${PROPOSE_REASON_ID}"`),status);assert.match(html,new RegExp(`id="${PROPOSE_REASON_ID}"[^>]*role="note"|role="note"[^>]*id="${PROPOSE_REASON_ID}"`),status);assert.match(html,reason,status);assert.equal(html.includes('无已注册执行能力'),false,status);}
 const loading=render(null);assert.match(tag(loading),/aria-describedby="application-propose-reason"/);assert.match(loading,/正在读取动作能力/);
});
test('a proposal-list policy failure shows actionable guidance and keeps the technical code secondary',()=>{
 const result=build({stdin:{contents:"export {listErrorGuidance,CapabilityNotice} from './features/application/AppPage.tsx';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const module={exports:{}};compileFunction(result.outputFiles[0].text,['require','module','exports'])(require,module,module.exports);
 const {listErrorGuidance,CapabilityNotice}=module.exports,error=Object.assign(Error('当前应用操作不可用，请重新读取。'),{status:403,code:'APPLICATION_POLICY_UNAVAILABLE'});
 const guidance=listErrorGuidance(error);
 assert.equal(guidance.level,'blocked');assert.equal(guidance.center,'SHARED');assert.match(guidance.hint,/共享配置 · 执行策略/);assert.equal(guidance.title.includes('APPLICATION_'),false);
 const html=renderToStaticMarkup(React.createElement(CapabilityNotice,{guidance,detail:error.message,testId:'application-list-error',role:'alert'}));
 assert.match(html,/data-testid="application-list-error"/);assert.match(html,/role="alert"/);assert.match(html,/执行策略未发布或未覆盖当前动作/);assert.match(html,/当前应用操作不可用/);assert.match(html,/请从侧边栏进入「共享配置」/);assert.match(html,/<code title="APPLICATION_POLICY_UNAVAILABLE">APPLICATION_POLICY_UNAVAILABLE<\/code>/);
 assert.equal(listErrorGuidance(Object.assign(Error('请求失败'),{code:'APPLICATION_REQUEST_REJECTED'})).center,undefined,'non-policy failures keep their own explanation');
});
