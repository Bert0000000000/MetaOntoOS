/** Use the native setup controls; browser fixtures intentionally have no model key. */
export async function dismissNativeSetup(page, timeout = 3000) {
  for (let step = 0; step < 6; step++) {
    const button = page.getByRole('button', { name: /^(继续|稍后配置|Continue|Configure later)$/ }).first();
    try { await button.waitFor({ state: 'visible', timeout }); }
    catch { return; }
    await button.click();
  }
}
