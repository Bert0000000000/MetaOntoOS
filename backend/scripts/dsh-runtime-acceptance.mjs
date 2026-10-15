import assert from 'node:assert/strict';
import {dismissNativeSetup} from '../../integrations/dsh-workbench/scripts/browser-support.mjs';

/** Actual official Agents and PostgreSQL publication, through the isolated account browser. */
export async function verifyDshRuntime({page,apiCall,check,waitFor,report,out,restartWorkbench}) {
  const runtime=async()=>{const result=await apiCall('/metaontoos-platform/dsh-runtime');assert.equal(result.status,200);return result.body;};
  const probe=async(action,label,preset,parent,sessionId)=>{const result=await apiCall('/metaontoos-dsh-acceptance','POST',{action,label,preset,parent,sessionId});assert.equal(result.status,200,JSON.stringify(result.body));return result.body;};
  const command=async(action,payload={})=>{const state=(await apiCall('/metaontoos-platform/shared-api/state')).body.state;const result=await apiCall('/metaontoos-platform/shared-api/commands','POST',{revision:state.revision,action,payload});assert.equal(result.status,200);return result.body.state;};
  const save=async flags=>{for(const [id,enabled] of Object.entries(flags))await command('dsh-save',{id,enabled});};
  const applied=async version=>{await waitFor(async()=>{const r=await runtime();return r.status==='applied'&&r.appliedVersion===version;},'dsh applied v'+version);return runtime();};
  let original,old,offVersion,teamVersion,nativeTeamSession,retainedTeam='team-standard';
  const nativeEditor=()=>page.locator('[data-conversation-content] [contenteditable="true"]');
  async function createNativeTeamSession(version=teamVersion){
    const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/session/create'&&r.request().method()==='POST');
    await page.getByRole('button',{name:'新建会话',exact:true}).first().click();
    const created=await response;assert.equal(created.status(),200);const envelope=await created.json();assert.equal(envelope.type,'server-response');
    assert.equal(envelope.rpcId,created.request().postDataJSON().rpcId);const result=envelope.result;assert.equal(result?.ok,true,result?.error?.message??'Native session creation failed');
    const id=result.value.sessionId;assert.match(id,/^session-[a-z0-9-]+$/);
    const editor=page.locator(`[data-conversation-session="${id}"] [contenteditable="true"]`);await editor.waitFor();assert.equal(await editor.isEditable(),true);
    const actual=await probe('inspect-native','native-web',undefined,undefined,id);
    assert.ok(actual.tools.includes('spawn_teammate'));assert.ok(actual.tools.includes('list_agents'));assert.equal(actual.policy.version,version);
    assert.equal(new Set(actual.tools).size,actual.tools.length);
    return id;
  }
  await check('dsh已发布版本真实应用，保存草稿不会改变官方Agent工具',async()=>{
    const state=(await apiCall('/metaontoos-platform/shared-api/state')).body.state;original=state.dsh.effective;
    const first=await applied(state.dsh.version);assert.equal(first.features.length,11);assert.deepEqual(first.flags,original);
    old=await probe('new','old-standard','standard');assert.ok(old.tools.includes('write'));assert.ok(old.tools.includes('subagent'));assert.equal(old.plan,true);assert.equal(old.policy.version,state.dsh.version);
    assert.equal(old.tools.includes('mcp__acceptance__probe'),false);
    await save({plan:false,goal:false,subagents:false,webSearch:false,webFetch:false,fileEditing:false,shell:false,backgroundJobs:false});
    const unchanged=await runtime();assert.equal(unchanged.appliedVersion,state.dsh.version);assert.deepEqual(unchanged.flags,original);
    assert.deepEqual(await probe('inspect','old-standard'),old);
  });
  await check('发布后新standard/ptc/cordis/minimal消费禁用策略，旧会话与子会话保持原generation',async()=>{
    offVersion=(await apiCall('/metaontoos-platform/shared-api/state')).body.state.dsh.version+1;
    // An optional bundle may request setup after the first actual Agent probe.
    await dismissNativeSetup(page,6000);
    await page.getByTestId('metaontoos-center-SHARED').click();await page.getByRole('button',{name:'dsh 功能开关',exact:true}).click();
    await page.getByRole('button',{name:'核对并发布开关',exact:true}).click();const dialog=page.getByRole('dialog',{name:'发布 dsh 功能配置？'});
    await dialog.getByRole('button',{name:'确认',exact:true}).click();await dialog.waitFor({state:'hidden'});await applied(offVersion);
    const prohibited=['write','edit','subagent','subagent_fork','get_goal','create_goal','update_goal','web_search','web_fetch','bash','pwsh','terminal_open','terminal_send','terminal_read','terminal_signal','terminal_close','terminal_list','job_list','job_output','job_kill','exit_plan_mode','mcp__acceptance__probe'];
    for(const id of ['standard','ptc','cordis','minimal']) {
      const actual=await probe('new','off-'+id,id);
      assert.deepEqual(actual.tools.filter(name=>prohibited.includes(name)),[],id+' forbidden tools');assert.equal(actual.plan,false);
      if(id!=='minimal')assert.ok(actual.tools.includes('read'),id+' retains file reading');
      assert.equal((await probe('mcp','off-'+id)).isError,true);
    }
    assert.deepEqual(await probe('inspect','old-standard'),old);
    const child=await probe('new','old-child',undefined,'old-standard');assert.ok(child.tools.includes('write'));assert.ok(child.tools.includes('subagent'));
    await page.getByTestId('metaontoos-center-SHARED').click();await page.getByRole('button',{name:'dsh 功能开关',exact:true}).click();await page.getByText('已应用',{exact:true}).waitFor();
    await page.screenshot({path:out+'/actual-disabled.png'});
  });
  await check('AgentTeam实际启用且多预设无重复注册，MCP准入开启，旧会话工具不变',async()=>{
    await save({...original,subagents:false,agentTeams:true,mcp:true,sessionLog:true});teamVersion=(await command('dsh-publish')).dsh.version;
    const receipt=await applied(teamVersion);assert.equal(receipt.flags.agentTeams,true);assert.equal(receipt.flags.subagents,false);
    assert.deepEqual(await probe('health','runtime'),{team:true,teamUi:true});
    for(const id of ['standard','ptc','cordis']) {
      const actual=await probe('new','team-'+id,id);
      for(const name of ['spawn_teammate','list_agents','send_message','team_task_list','write','read','mcp__acceptance__probe'])assert.ok(actual.tools.includes(name),id+' '+name);
      assert.equal(new Set(actual.tools).size,actual.tools.length);assert.equal(actual.tools.includes('subagent'),false);assert.equal(actual.plan,true);
      const mcp=await probe('mcp','team-'+id);
      // PTC deliberately refuses model-direct end-tool calls; its SDK owns nested dispatch.
      assert.equal(mcp.isError,id==='ptc',id+' preserves its dispatch protocol');if(id!=='ptc')assert.equal(mcp.value,true);
    }
    const minimal=await probe('new','team-minimal','minimal');assert.equal(minimal.tools.includes('spawn_teammate'),false);
    assert.deepEqual(await probe('inspect','old-standard'),old);
    const stillOff=await probe('inspect','off-standard');assert.equal(stillOff.tools.includes('write'),false);assert.equal(stillOff.tools.includes('spawn_teammate'),false);
    const second=await probe('new','team-second','standard');assert.ok(second.tools.includes('spawn_teammate'));
    await probe('select','team-standard','minimal');await waitFor(async()=>!(await probe('inspect','team-standard')).tools.includes('spawn_teammate'),'Team tools removed after native preset selection');
    assert.equal((await probe('inspect','team-second')).tools.includes('spawn_teammate'),true);
    await probe('select','team-standard','standard');await waitFor(async()=>(await probe('inspect','team-standard')).tools.includes('spawn_teammate'),'Team tools restored after native preset selection');
    await probe('select','off-standard','standard');await waitFor(async()=>(await probe('inspect','off-standard')).tools.includes('write'),'Blank old generation rebinds current policy');
    assert.equal((await probe('mcp','off-standard')).isError,false);
    const latest=(await apiCall('/metaontoos-platform/shared-api/state')).body;
    await page.getByRole('button',{name:'刷新配置',exact:true}).click();await page.getByText('已应用',{exact:true}).waitFor();
    await waitFor(async()=>new RegExp('实例应用版本\\s*v'+teamVersion).test(await page.getByTestId('dsh-runtime-panel').innerText()),'Shared UI exact applied version');
    await page.screenshot({path:out+'/actual-team-enabled.png'});
    assert.equal(latest.state.dsh.version,teamVersion);
    report.dshRuntime={offVersion,teamVersion,realAgentPresets:['standard','ptc','cordis','minimal'],oldGenerationPreserved:true,nativeBlankPresetSelection:true,officialTeamBrowserModule:true,mcp:'real tool-registry admission probe; no external MCP server configured',modelRequests:0};
  });
  await check('原生Team插件已选用时网页新建会话可编辑，团队工具无重复注册',async()=>{
    nativeTeamSession=await createNativeTeamSession();report.dshRuntime.nativeWebSessionCreation=true;
    // Native empty sessions are provisional until their first durable event.
    // Use the official barrier so this model-free fixture represents a saved session.
    assert.equal((await probe('flush-native','native-saved',undefined,undefined,nativeTeamSession)).persisted,true);
    report.dshRuntime.nativeWebSessionDurablyFlushed=true;
    await page.screenshot({path:out+'/native-team-session.png'});
  });
  await check('Team已发布开启时宿主冷启动等待依赖并重新读回官方团队工具',async()=>{
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('dsh.sessions.current')??'{}').sessionId),nativeTeamSession);
    await restartWorkbench();await applied(teamVersion);
    const listed=await apiCall('/api/session/list','POST',{type:'client-request',rpcId:crypto.randomUUID(),method:'session/list',payload:{args:{_request:{}}}});
    report.dshRuntime.nativeColdList={ok:listed.body?.result?.ok,count:listed.body?.result?.value?.items?.length,containsSavedSession:listed.body?.result?.value?.items?.some(item=>item.sessionId===nativeTeamSession)};
    assert.equal(listed.body?.result?.ok,true,JSON.stringify(listed.body?.result?.error));assert.equal(report.dshRuntime.nativeColdList.containsSavedSession,true);
    // Finish the official restoration before changing the main panel: navigation
    // intentionally cancels an in-flight workspace selection.
    await page.locator(`[data-conversation-session="${nativeTeamSession}"] [contenteditable="true"]`).waitFor();
    const actual=await probe('new','restarted-team','standard');assert.ok(actual.tools.includes('spawn_teammate'));assert.ok(actual.tools.includes('list_agents'));assert.ok(actual.tools.includes('mcp__acceptance__probe'));assert.equal(actual.policy.version,teamVersion);
    assert.deepEqual(await probe('health','runtime'),{team:true,teamUi:true});retainedTeam='restarted-team';
    report.dshRuntime.coldStartWithTeamEnabled=true;
    await page.getByTestId('metaontoos-center-SHARED').click();await page.getByRole('button',{name:'dsh 功能开关',exact:true}).click();await page.getByText('已应用',{exact:true}).waitFor();
    await page.screenshot({path:out+'/actual-team-cold-start.png'});
  });
  await check('冷启动恢复原网页会话并可再建新会话，原输入区保持可用',async()=>{
    await nativeEditor().waitFor();assert.equal(await nativeEditor().isEditable(),true);
    assert.equal(await page.locator('[data-conversation-content]').getAttribute('data-conversation-session'),nativeTeamSession);
    assert.ok((await probe('inspect-native','resumed-native',undefined,undefined,nativeTeamSession)).tools.includes('spawn_teammate'));
    assert.notEqual(await createNativeTeamSession(),nativeTeamSession);report.dshRuntime.nativeWebSessionResume=true;
    await page.screenshot({path:out+'/native-team-resumed.png'});
    await page.getByTestId('metaontoos-center-SHARED').click();await page.getByRole('button',{name:'dsh 功能开关',exact:true}).click();
  });
  await check('完整原生插件组合下连续发布后可反复创建实际网页会话',async()=>{
    report.dshRuntime.repeatedPublication=[];
    for(let i=0;i<6;i++){
      await save({webFetch:i%2!==0});
      const version=(await command('dsh-publish')).dsh.version;await applied(version);
      await createNativeTeamSession(version);report.dshRuntime.repeatedPublication.push(version);
    }
  });
  await check('重新发布可恢复直接委派并禁用Team/MCP，已有团队会话保留工具',async()=>{
    await save({...original,agentTeams:false,subagents:true,mcp:false});const version=(await command('dsh-publish')).dsh.version;await applied(version);
    const restored=await probe('new','restored','standard');assert.ok(restored.tools.includes('write'));assert.ok(restored.tools.includes('subagent'));assert.equal(restored.tools.includes('spawn_teammate'),false);assert.equal(restored.tools.includes('mcp__acceptance__probe'),false);
    assert.ok((await probe('inspect',retainedTeam)).tools.includes('spawn_teammate'));
    await page.getByTestId('metaontoos-center-SHARED').click();
    await page.getByRole('button',{name:'成员与身份',exact:true}).click();
  });
}
