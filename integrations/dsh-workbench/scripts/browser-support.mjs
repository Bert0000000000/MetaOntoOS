/** Use the native setup controls; browser fixtures intentionally have no model key. */
export async function dismissNativeSetup(page, timeout = 3000) {
  const deadline=Date.now()+30000;
  for (let step = 0; step < 6&&Date.now()<deadline;) {
    const button = page.getByRole('button', { name: /^(继续|稍后配置|Continue|Configure later)$/ }).first();
    try { await button.waitFor({ state: 'visible', timeout }); }
    catch { return; }
    try {await button.click({timeout:1000});step++;}
    catch(error) {
      // Stored credentials can finish setup while its disabled Continue button is awaiting actionability.
      // Keep each click bounded so a disappeared native dialog cannot leave an orphaned click pending.
      if(error.name!=='TimeoutError')throw error;
      if(await button.count()===0||!await button.isVisible())return;
    }
  }
}

/** Media emulation resolves before dsh's native presenter applies the resolved palette. */
export async function setNativeColorScheme(page, colorScheme) {
  await page.emulateMedia({colorScheme});
  await page.waitForFunction(dark=>document.body.hasAttribute('data-ds-dark-theme')===dark,colorScheme==='dark');
}
