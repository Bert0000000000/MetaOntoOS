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
  const close=welcome.locator('..').getByRole('button',{name:/^(关闭|Close)$/});
  try{await close.click({timeout:2000,force:true});}catch{await page.keyboard.press('Escape');}
  await welcome.waitFor({state:'hidden',timeout:3000});
}

/** Media emulation resolves before dsh's native presenter applies the resolved palette. */
export async function setNativeColorScheme(page, colorScheme) {
  await page.emulateMedia({colorScheme});
  await page.waitForFunction(dark=>document.body.hasAttribute('data-ds-dark-theme')===dark,colorScheme==='dark');
}
