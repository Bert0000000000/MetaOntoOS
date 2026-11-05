import test from 'node:test';
import assert from 'node:assert/strict';
import {semanticComponentDriver,dataButton,dataText,findDataElement} from './semantic-component-driver.mjs';

const d=semanticComponentDriver();
const event={id:'88888888-8888-4888-8888-888888888888',eventType:'COMPLETE',occurredAt:'2026-11-05T12:00:00.000Z',aggregateKind:'run',aggregateId:'run-1',status:'delivered',attempts:1,replays:0};
const detail={...event,lastError:null,availableAt:'2026-11-05T12:00:01.000Z',deliveredAt:'2026-11-05T12:00:02.000Z',lastReplayedAt:null,createdAt:'2026-11-05T12:00:00.000Z',payload:{eventType:'COMPLETE',run:{runId:'run-1'},job:{namespace:'metaontoos:test',name:'dataset:abc'}}};
const relay=(enabled,sinkConfigured)=>({enabled,intervalMs:15000,maxAttempts:5,sinkConfigured});
function service({items=[event],error,relayState=relay(false,false)}={}){
 const calls=[];
 return {calls,events:async()=>{if(error)throw error;return {items,nextCursor:null,relay:relayState};},event:async id=>{calls.push(['detail',id]);return detail;},replayEvent:async id=>{calls.push(['replay',id]);return {...detail,status:'pending',replays:1};}};
}

test('the event panel lists bounded events, explicitly reports a disabled relay and replays by id',async()=>{
 const integration=service();
 const view=d.mount(d.DataEventPanel,{integration});await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/事件出口/);assert.match(text,/完成 · 运行/);assert.match(text,/已投递/);assert.match(text,/尝试 1/);
 assert.match(text,/events\.relay\.enabled=false/);assert.match(text,/不会自动投递/);
 const title=findDataElement(view.tree,element=>element.type==='button'&&dataText(element).includes('完成 · 运行'));
 title.props.onClick();await view.flush();
 assert.match(dataText(view.tree),/OpenLineage JSON/);assert.match(dataText(view.tree),/metaontoos:test/);
 assert.deepEqual(integration.calls[0],['detail',event.id]);
 const replay=dataButton(view.tree,'重放事件');assert.ok(replay);
 replay.props.onClick();await view.flush();
 assert.deepEqual(integration.calls.at(-1),['replay',event.id]);
 assert.match(dataText(view.tree),/第 1 \/ 3 次重放/);
 view.unmount();
});

test('an enabled sink and an enabled internal bus are distinguishable states',async()=>{
 const internal=service({relayState:relay(true,false)}),first=d.mount(d.DataEventPanel,{integration:internal});await first.flush();
 assert.doesNotMatch(dataText(first.tree),/events\.relay\.enabled=false/);
 assert.match(dataText(first.tree),/未配置 sink/);assert.match(dataText(first.tree),/内部事件总线/);
 first.unmount();
 const sink=service({relayState:relay(true,true)}),second=d.mount(d.DataEventPanel,{integration:sink});await second.flush();
 assert.doesNotMatch(dataText(second.tree),/未配置 sink/);assert.match(dataText(second.tree),/relay 已启用/);assert.match(dataText(second.tree),/15,000/);
 second.unmount();
});

test('empty, error and replay-limit states keep an explicit message',async()=>{
 const empty=service({items:[]}),first=d.mount(d.DataEventPanel,{integration:empty});await first.flush();
 assert.match(dataText(first.tree),/还没有事件记录/);
 first.unmount();
 const failed=service({error:Object.assign(new Error('需要完整数据读取权限。'),{status:403,code:'FORBIDDEN'})}),second=d.mount(d.DataEventPanel,{integration:failed});await second.flush();
 assert.match(dataText(second.tree),/没有此操作需要的数据权限/);
 second.unmount();
 const limited=service({items:[{...event,replays:3}]}),third=d.mount(d.DataEventPanel,{integration:limited});await third.flush();
 assert.equal(dataButton(third.tree,'重放事件'),null,'an event at the replay limit has no replay action');
 third.unmount();
});
