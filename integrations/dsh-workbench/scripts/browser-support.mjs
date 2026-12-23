/** Use the native setup controls; browser fixtures intentionally have no model key. */
export async function dismissNativeSetup(page, timeout = 3000) {
  const deadline=Date.now()+30000;
  for (let step=0; step<6 && Date.now()<deadline;) {
    const button=page.getByRole('button',{name:/^(继续|稍后配置|Continue|Configure later)$/}).first();
    try { await button.waitFor({state:'visible',timeout}); } catch { break; }
    try { await button.click({timeout:1000}); step++; }
    catch(error) {
      if(error.name!=='TimeoutError')throw error;
      if(await button.count()===0 || !await button.isVisible())break;
    }
  }
  // The current native welcome screen can appear after Continue disappears.
  const welcome=page.getByText('开始使用',{exact:true});
  try { await welcome.waitFor({state:'visible',timeout:5000}); }
  catch { return; }
  // The close control lives in the welcome header, not the text's immediate
  // parent in every native layout. Scope it to the owning dialog when present.
  const dialog=page.getByRole('dialog',{name:'开始使用'});
  const close=(await dialog.count() ? dialog : welcome.locator('..')).getByRole('button',{name:/^(关闭|Close)$/}).first();
  try{await close.click({timeout:2000,force:true});}catch{await page.keyboard.press('Escape');}
  try { await welcome.waitFor({state:'hidden',timeout:3000}); return; }
  catch { /* The native layer can animate over the first click; retry its close control. */ }
  if(await close.isVisible().catch(()=>false))await close.click({timeout:2000,force:true}).catch(()=>{});
  if(await welcome.isVisible().catch(()=>false))await page.keyboard.press('Escape');
  await welcome.waitFor({state:'hidden',timeout:5000});
}

/**
 * The grouped center menu lives in the DSH sidebar and deliberately has no
 * platform-home entry. Inside a center frame the breadcrumb returns home; from
 * a native session or another host panel the account row in the sidebar footer
 * does. An already visible home is left untouched.
 */
export async function openPlatformHome(page) {
  const home=page.getByTestId('platform-home');
  if(await home.isVisible().catch(()=>false)){ await home.waitFor(); return; }
  const crumb=page.getByTestId('metaontoos-home').first();
  const account=page.locator('[aria-label="返回平台首页与账户"]').first();
  const back=await crumb.isVisible().catch(()=>false)?crumb:account;
  // A native setup/preview overlay can keep fading over the sidebar right
  // after admission; retry after closing it instead of clicking through it.
  for(let attempt=0;attempt<3;attempt++){
    try { await back.click({timeout:2500}); break; }
    catch {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      if(attempt===2)await back.click({force:true});
    }
  }
  await home.waitFor();
}

/**
 * Center links live in the MetaOntoOS group of DSH's native sidebar. Return to
 * platform home first when a native conversation or another host panel hides
 * the sidebar to the collapsed rail, then enter the requested center.
 */
export async function openCenter(page, center) {
  const target=page.getByTestId(`metaontoos-center-${center}`).first();
  if(!(await target.isVisible().catch(()=>false))){
    await openPlatformHome(page);
  }
  await target.waitFor({state:'visible'});
  await target.click();
}

/** Media emulation resolves before dsh's native presenter applies the resolved palette. */
export async function setNativeColorScheme(page, colorScheme) {
  await page.emulateMedia({colorScheme});
  await page.waitForFunction(dark=>document.body.hasAttribute('data-ds-dark-theme')===dark,colorScheme==='dark');
}
