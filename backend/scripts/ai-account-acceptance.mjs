import assert from 'node:assert/strict';
import {resolve} from 'node:path';

/** Uses real GoTrue accounts and the actual identity-bound workbench services. */
export async function verifyAiAccountSwitch({page,context,check,apiCall,admin,workspaceId,adminEmail,writerEmail,password,createdUsers,out,report}){
  const prefix='/metaontoos-platform/ai-api';
  let saved;
  await check('AI方法使用真实账号权限与服务端作者，旧账号在途响应不能覆盖切换后的输入',async()=>{
    const shared=(await apiCall('/metaontoos-platform/shared-api/state')).body.state;
    assert.equal((await apiCall('/metaontoos-platform/shared-api/commands','POST',{revision:shared.revision,action:'member-save',payload:{id:'acceptance-writer',name:'验收第二管理员',kind:'human',email:writerEmail,roleIds:['administrator'],delegateId:''}})).status,200);
    const account=await apiCall('/metaontoos-platform/auth/accounts','POST',{principalId:'acceptance-writer',email:writerEmail,password});
    assert.equal(account.status,200);createdUsers.set(account.body.id,writerEmail);
    const originalSession=(await apiCall('/metaontoos-platform/auth/session')).body;
    await page.getByTestId('metaontoos-center-AI').click();await page.getByTestId('ai-frontend').waitFor();
    const editor=()=>page.locator('.moo-ai-editor');
    await page.getByRole('button',{name:'新建方法',exact:true}).click();
    await editor().getByLabel('方法标识',{exact:true}).fill('account_method');
    await editor().getByLabel('方法名称',{exact:true}).fill('真实账号方法');
    await editor().getByLabel('方法目标',{exact:true}).fill('核验权限和身份切换');
    await editor().getByLabel('适用情形 1',{exact:true}).fill('同一浏览器切换账号');
    await editor().getByLabel('假设 1',{exact:true}).fill('账号由真实身份服务验证');
    await editor().getByRole('button',{name:'保存草稿',exact:true}).click();
    await page.getByRole('heading',{name:'真实账号方法',exact:true}).waitFor();
    saved=(await apiCall(prefix+'/resources')).body.resources.find(x=>x.key==='account_method');
    assert.ok(saved);assert.equal(saved.createdBy,originalSession.user.principalId);
    const [row]=await admin`select created_by,draft from metaontoos_ai.resources where workspace_id=${workspaceId} and id=${saved.id}`;
    assert.equal(row.created_by,originalSession.user.principalId);assert.equal(row.draft.goal,'核验权限和身份切换');

    let release,observedResolve,observedReject,work,writes=0;
    const gate=new Promise(ok=>{release=ok;}),observed=new Promise((ok,no)=>{observedResolve=ok;observedReject=no;});
    const hold=route=>{
      if(route.request().method()!=='PUT')return route.continue();
      writes++;
      work=(async()=>{try{const response=await route.fetch();observedResolve({status:response.status(),body:await response.json()});await gate;await route.fulfill({response});}catch(error){observedReject(error);throw error;}})();
      return work;
    };
    const switchPage=await context.newPage();await switchPage.goto(new URL('/website/login',page.url()).href);
    async function switchTo(email,principalId){
      const result=await apiCall('/metaontoos-platform/auth/login','POST',{email,password},switchPage);assert.equal(result.status,200);assert.equal(result.body.user.principalId,principalId);
      // A sibling tab changed the real HttpOnly session cookie. The workbench's
      // normal focus listener must now re-read the actual server session.
      await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
      await page.getByTestId('ai-frontend').waitFor();
      await page.waitForFunction(()=>!document.querySelector('.moo-ai-editor'));
      assert.equal((await apiCall('/metaontoos-platform/auth/session')).body.user.principalId,principalId);
    }
    await page.route('**'+prefix+'/resources/'+saved.id,hold);
    try{
      await page.getByRole('button',{name:'编辑草稿',exact:true}).click();
      await editor().getByLabel('方法名称',{exact:true}).fill('第一账号延迟保存');
      await editor().getByRole('button',{name:'保存草稿',exact:true}).click();
      let timer;
      const committed=await Promise.race([observed,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Real AI write did not reach the held response.')),20000);})]).finally(()=>clearTimeout(timer));assert.equal(committed.status,200);
      await switchTo(writerEmail,'acceptance-writer');
      await page.getByRole('button',{name:'新建方法',exact:true}).click();
      await editor().getByLabel('方法名称',{exact:true}).fill('第二账号尚未提交的输入');
      release();await work;
      await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
      assert.equal(await editor().getByLabel('方法名称',{exact:true}).inputValue(),'第二账号尚未提交的输入');
      assert.equal(await page.getByText('草稿已保存，并已从服务端重新读取。',{exact:true}).count(),0);
      assert.equal(writes,1);
      await page.screenshot({path:resolve(out,'ai-account-switch.png')});
      await switchTo(adminEmail,originalSession.user.principalId);
      assert.equal(await editor().count(),0);
      const current=await apiCall(prefix+'/resources/'+saved.id);assert.equal(current.status,200);
      assert.equal(current.body.name,'第一账号延迟保存');assert.equal(current.body.updatedBy,originalSession.user.principalId);
      report.aiAccountSwitch={provider:'real GoTrue',sharedMethodId:saved.id,pendingWrites:writes,secondAccountInputIsolated:true,oldResponseIgnored:true};
    }finally{release();await work?.catch(()=>{});await page.unroute('**'+prefix+'/resources/'+saved.id,hold);await switchPage.close();}
  });
  return saved;
}
