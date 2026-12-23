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
 * alpha.5 restores a native session as a sidebar panel; select the platform
 * home explicitly instead of assuming it is the initially visible main panel.
 */
export async function openPlatformHome(page) {
  // The persistent home entry is the sidebar account row. It is available
  // from native DSH sessions as well as from the platform's own pages.
  const home=page.getByTestId('metaontoos-home').first();
  if(await home.count() && await home.isVisible()){
    // A native setup/preview overlay can keep fading over the sidebar right
    // after admission; retry after closing it instead of clicking through it.
    for(let attempt=0;attempt<3;attempt++){
      try { await home.click({timeout:2500}); break; }
      catch {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
        if(attempt===2)await home.click({force:true});
      }
    }
  }
  await page.getByTestId('platform-home').waitFor();
}

/**
 * Center links live in the MetaOntoOS workbench header, not in DSH's native
 * sidebar. Return to platform home first when a native conversation or another
 * host panel is currently active, then enter the requested center.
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
