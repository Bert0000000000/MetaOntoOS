import test from 'node:test';
import assert from 'node:assert/strict';
import {semanticComponentDriver,dataButton,dataText,findDataElement} from './semantic-component-driver.mjs';
import {context,run} from './mapping-fixture.mjs';

const d=semanticComponentDriver();
const descendants=['SemanticWorkspaceGate','DataMappingPanel','MappingRunPanel'];
const status=state=>({engine:'neo4j',state});
const semantic=(read=async()=>status('ready'))=>({status:read});
const mapping=(extra={})=>({context:async()=>context,runs:async()=>({items:[run],page:1,pageSize:20,total:1}),...extra});
const base=(extra={})=>({service:{},integration:{datasets:async()=>({items:[]}),runs:async()=>({items:[],page:1,pageSize:20,total:0})},mapping:mapping(),semantic:semantic(),recoveryKey:'account-a',...extra});
async function open(view,entry='映射'){
 if(entry==='映射'){dataButton(view.tree,'数据目录').props.onClick();await view.flush();findDataElement(view.tree,e=>e.type?.name==='DataPage').props.onOpenMapping();await view.flush();return;}
 dataButton(view.tree,entry).props.onClick();await view.flush();
}
const mount=(props=base())=>d.mount(d.DataCenterPage,props,{descendants});
const boundary=tree=>findDataElement(tree,e=>e.props['data-testid']==='semantic-workspace-gate');

test('graph-dependent data center entries check storage before mounting their actual mapping workspace',async()=>{
 for(const entry of ['映射','待处理','运行记录']){
  let release,signal;const calls=[];
  const view=mount(base({semantic:semantic(s=>{signal=s;return new Promise(resolve=>{release=resolve;});}),mapping:mapping({context:async()=>{calls.push('context');return context;},runs:async()=>{calls.push('runs');return{items:[],page:1,pageSize:20,total:0};}})}));
  await open(view,entry);assert.ok(boundary(view.tree),'graph workspace must expose its storage readiness boundary');assert.match(dataText(view.tree),/正在检查/);assert.deepEqual(calls,[],'mapping requests must wait for ready');
  release(status('ready'));await view.flush();assert.deepEqual(calls,[entry==='映射'?'context':'runs']);assert.equal(boundary(view.tree),null);view.unmount();assert.equal(signal.aborted,true);
 }
});

test('unconfigured and unavailable storage stay distinct, keep file and HTTP workflows reachable, and retry readiness',async()=>{
 for(const state of ['unconfigured','unavailable']){
  let reads=0;const props=base({semantic:semantic(async()=>{reads++;return status(reads===1?state:'ready');})}),view=mount(props);
  await open(view);assert.ok(boundary(view.tree));assert.match(dataText(view.tree),state==='unconfigured'?/本体权威存储未配置/:/本体权威存储暂不可用/);assert.equal(Boolean(findDataElement(view.tree,e=>e.props['data-testid']==='data-mapping-panel')),false);assert.equal(findDataElement(view.tree,e=>e.props.role==='alert'),null);
  dataButton(view.tree,'添加数据').props.onClick();await view.flush();assert.ok(findDataElement(view.tree,e=>e.type?.name==='DataDatasetCreator'));
  dataButton(view.tree,'前往数据源').props.onClick();await view.flush();assert.ok(findDataElement(view.tree,e=>e.type?.name==='DataSourceManager'));
  await open(view);assert.ok(findDataElement(view.tree,e=>e.props['data-testid']==='data-mapping-panel'));assert.equal(reads,2);view.unmount();
  let attempt=0;const retry=mount(base({semantic:semantic(async()=>status(++attempt===1?state:'ready'))}));await open(retry);dataButton(retry.tree,'重新检查').props.onClick();await retry.flush();assert.ok(findDataElement(retry.tree,e=>e.props['data-testid']==='data-mapping-panel'));assert.equal(attempt,2);retry.unmount();
 }
});

test('status authentication, authorization, network and schema failures remain retryable errors',async()=>{
 for(const error of [Object.assign(Error('会话已过期'),{status:401,code:'AUTH_REQUIRED'}),Object.assign(Error('无权读取状态'),{status:403,code:'PERMISSION_DENIED'}),TypeError('网络连接失败'),Object.assign(Error('本体数据响应无效'),{code:'INVALID_SEMANTIC_RESPONSE'}),Object.assign(Error('状态依据已变化'),{status:409,code:'STATE_CONFLICT'})]){
  let reads=0;const view=mount(base({semantic:semantic(async()=>{if(++reads===1)throw error;return status('ready');})}));await open(view);
  const alert=findDataElement(view.tree,e=>e.props.role==='alert');assert.ok(alert);assert.match(dataText(alert),new RegExp(error.message));if(error.status)assert.match(dataText(alert),new RegExp(String(error.status)));if(error.code)assert.match(dataText(alert),new RegExp(error.code));assert.equal(dataText(view.tree).includes('本体权威存储未配置'),false);assert.equal(dataText(view.tree).includes('本体权威存储暂不可用'),false);assert.equal(dataText(view.tree).includes('没有映射运行'),false);
  dataButton(view.tree,'重新检查').props.onClick();await view.flush();assert.ok(findDataElement(view.tree,e=>e.props['data-testid']==='data-mapping-panel'));view.unmount();
 }
});

test('ready workspaces retain drafts across incidental parent renders and surface actual downstream errors',async()=>{
 let reads=0;const props=base({semantic:semantic(async()=>{reads++;return status('ready');})}),view=mount(props);await open(view);
 dataButton(view.tree,'下一步：已发布类型').props.onClick();await view.flush();assert.ok(dataButton(view.tree,'下一步：字段转换'));
 dataButton(view.tree,'添加数据').props.onClick();await view.flush();view.render({...props});await view.flush();assert.ok(dataButton(view.tree,'下一步：字段转换'));assert.equal(reads,1);view.unmount();
 for(const entry of ['映射','待处理','运行记录']){
  const failure=Object.assign(Error('真实映射服务失败'),{status:404,code:'DATA_MAPPING_UNAVAILABLE'}),view=mount(base({mapping:mapping({context:async()=>{throw failure;},runs:async()=>{throw failure;}})}));await open(view,entry);assert.match(dataText(view.tree),/真实映射服务失败.*404.*DATA_MAPPING_UNAVAILABLE/);assert.equal(dataText(view.tree).includes('本体权威存储未配置'),false);view.unmount();
 }
});

test('identity and service generations abort pending checks and reject late ready responses',async()=>{
 for(const change of ['identity','service']){
  let oldRelease,oldSignal,newRelease;const old=semantic(signal=>{oldSignal=signal;return new Promise(resolve=>{oldRelease=resolve;});}),fresh=semantic(()=>new Promise(resolve=>{newRelease=resolve;}));
  const props=base({semantic:old}),view=mount(props);await open(view);const gateTree=boundary(view.tree),releaseOld=oldRelease;assert.ok(gateTree);
  const next={...props,...(change==='identity'?{recoveryKey:'account-b'}:{semantic:fresh})};view.render(next);assert.equal(oldSignal.aborted,true);assert.equal(Boolean(findDataElement(view.tree,e=>e.props['data-testid']==='data-mapping-panel')),false);await view.flush();await open(view);releaseOld(status('ready'));await view.flush();assert.match(dataText(view.tree),/正在检查/);assert.equal(Boolean(findDataElement(view.tree,e=>e.props['data-testid']==='data-mapping-panel')),false);
  if(change==='service'){newRelease(status('unconfigured'));await view.flush();assert.match(dataText(view.tree),/未配置/);}view.unmount();
 }
});

test('a ready account workspace clears immediately before a new account becomes ready',async()=>{
 let reads=0,release;const s=semantic(async()=>++reads===1?status('ready'):new Promise(resolve=>{release=resolve;})),props=base({semantic:s}),view=mount(props);await open(view);assert.match(dataText(view.tree),/产品副本/);
 view.render({...props,recoveryKey:'account-b'});assert.equal(dataText(view.tree).includes('产品副本'),false);await view.flush();await open(view);assert.match(dataText(view.tree),/正在检查/);release(status('unavailable'));await view.flush();assert.match(dataText(view.tree),/暂不可用/);assert.equal(dataText(view.tree).includes('产品副本'),false);view.unmount();
});

test('missing status service is an explicit error and files remain available',async()=>{
 const view=mount(base({semantic:undefined}));await open(view);assert.ok(findDataElement(view.tree,e=>e.props.role==='alert'));assert.equal(dataText(view.tree).includes('未配置'),false);dataButton(view.tree,'前往文件与接口').props.onClick();await view.flush();assert.ok(findDataElement(view.tree,e=>e.type?.name==='DataPage'));view.unmount();
});

test('the shared gate itself clears ready children and aborts checks on identity or service replacement',async()=>{
 const page=d.mount(d.DataCenterPage,base());await open(page);const element=findDataElement(page.tree,e=>e.type?.name==='SemanticWorkspaceGate');assert.ok(element);page.unmount();
 for(const change of ['identity','service']){
  let releaseOld,oldSignal,newSignal,reads=0;const old=semantic(signal=>{oldSignal=signal;if(++reads===1)return Promise.resolve(status('ready'));if(reads===2)return new Promise(resolve=>{releaseOld=resolve;});newSignal=signal;return Promise.resolve(status('unavailable'));}),fresh=semantic(signal=>{newSignal=signal;return Promise.resolve(status('unavailable'));});
  const props={...element.props,service:old,identityKey:'a'},view=d.mount(element.type,props,{descendants});await view.flush();assert.match(dataText(view.tree),/产品副本/);
  const readySignal=oldSignal,pending={...props,identityKey:'b'};view.render(pending);assert.equal(dataText(view.tree).includes('产品副本'),false);assert.equal(readySignal.aborted,true);const pendingSignal=oldSignal;
  view.render(change==='identity'?{...pending,identityKey:'c'}:{...pending,service:fresh});assert.equal(pendingSignal.aborted,true);await view.flush();releaseOld(status('ready'));await view.flush();assert.match(dataText(view.tree),/暂不可用/);assert.equal(dataText(view.tree).includes('产品副本'),false);view.unmount();assert.equal(newSignal.aborted,true);
 }
});

test('StrictMode effect replay aborts the first check and lets the replacement check become ready',async()=>{
 const page=d.mount(d.DataCenterPage,base());await open(page);const element=findDataElement(page.tree,e=>e.type?.name==='SemanticWorkspaceGate');assert.ok(element);page.unmount();
 const signals=[],releases=[],view=d.mount(element.type,{...element.props,service:semantic(signal=>{signals.push(signal);return new Promise(resolve=>{releases.push(resolve);});})},{descendants});
 view.replayEffects();assert.equal(signals[0].aborted,true);assert.equal(signals[1].aborted,false);releases[0](status('unconfigured'));releases[1](status('ready'));await view.flush();assert.match(dataText(view.tree),/产品副本/);assert.equal(dataText(view.tree).includes('未配置'),false);view.unmount();assert.equal(signals[1].aborted,true);
});
