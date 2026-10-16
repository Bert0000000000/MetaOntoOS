/** Create an explicit native preset before opening; existing Session input remains under its owner. */
export async function startMetaOntoOSConversation(ctx,{current}){
 const valid=()=>{if(!current())throw new Error('当前账号已变化，请重新打开数字员工。');};valid();
 const navigation=ctx.layout.beginNavigation();
 const source=ctx.workspaces.list,rows=source.getSnapshot().items,selected=ctx.uiSession?.adapter.current.getSnapshot().key;
 let workspace=rows.find(row=>selected&&row.sessionIds.includes(selected))??(rows.length===1?rows[0]:undefined);
 if(!workspace)try{workspace=await ctx.workspaces.initializeDefault(navigation);}catch{valid();throw new Error('默认工作区暂不可用，请重试。');}
 valid();if(navigation.aborted)throw new Error('已有其他页面导航，未切换当前会话。');
 if(typeof workspace?.workspaceId!=='string'||!workspace.workspaceId||workspace.workspaceId.length>256||/[\x00-\x1f]/.test(workspace.workspaceId))throw Object.assign(new Error('请先在侧边栏打开一个工作区内的会话，再启动 MetaOntoOS。'),{code:'METAONTOOS_WORKSPACE_REQUIRED'});
 let response;try{response=await ctx.remote.session.create({workspaceId:workspace.workspaceId,agentPreset:'metaontoos'});}catch{valid();throw new Error('原生 MetaOntoOS 会话创建失败，请重试。');}
 valid();if(navigation.aborted)throw new Error('已有其他页面导航，未切换当前会话。');
 if(response?.ok!==true||response.value?.agentPreset!=='metaontoos'||typeof response.value?.sessionId!=='string'||!response.value.sessionId||response.value.sessionId.length>256||/[\x00-\x1f]/.test(response.value.sessionId))throw new Error('原生 MetaOntoOS 预设未确认，未切换当前会话。');
 // Raw preset-aware creation does not publish ClientSessions' local catalogue row.
 // Public navigation retains only Host-discovered identities, including blank sessions.
 for(let attempt=0;attempt<2;attempt++){
  try{await ctx.sessions.refresh();}catch{valid();throw new Error('原生会话目录同步失败，请重试。');}
  valid();if(navigation.aborted)throw new Error('已有其他页面导航，未切换当前会话。');
  if(ctx.sessions.list.getSnapshot().ids.includes(response.value.sessionId))break;
  if(attempt===1)throw new Error('原生会话尚未进入当前目录，请重试。');
 }
 const belongs=()=>source.getSnapshot().items.some(row=>row.workspaceId===workspace.workspaceId&&row.sessionIds.includes(response.value.sessionId));
 if(!belongs())await new Promise((resolve,reject)=>{
  let stop=()=>{},settled=false;const finish=error=>{if(settled)return;settled=true;clearTimeout(timer);stop();navigation.removeEventListener('abort',changed);error?reject(error):resolve();};
  const changed=()=>{try{valid();if(navigation.aborted)throw Error('已有其他页面导航，未切换当前会话。');if(belongs())finish();}catch(error){finish(error);}};
  const timer=setTimeout(()=>finish(Error('原生会话的工作区归属尚未同步，请重试。')),10000);stop=source.subscribe(changed);if(settled){stop();return;}navigation.addEventListener('abort',changed,{once:true});changed();
 });
 valid();if(navigation.aborted)throw new Error('已有其他页面导航，未切换当前会话。');
 ctx.uiWorkspace.openSession(response.value.sessionId);
}
