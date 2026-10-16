/** Create an explicit native preset before opening; existing Session input remains under its owner. */
export async function startMetaOntoOSConversation(ctx,{current,cwd='/workspace'}){
 const valid=()=>{if(!current())throw new Error('当前账号已变化，请重新打开数字员工。');};valid();
 const navigation=ctx.layout.beginNavigation();
 let response;try{response=await ctx.remote.session.create({cwd,agentPreset:'metaontoos'});}catch{valid();throw new Error('原生 MetaOntoOS 会话创建失败，请重试。');}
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
 ctx.uiWorkspace.openSession(response.value.sessionId);
}
