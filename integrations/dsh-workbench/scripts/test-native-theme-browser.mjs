// Isolated timing regression: no business API, account, database, or shared Chrome session.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import * as support from './browser-support.mjs';

const {chromium}=createRequire(import.meta.url)('../../../docs/prototypes/tests/browser-runtime.cjs');
const browser=await chromium.launch({headless:true});
try {
  const page=await browser.newPage({colorScheme:'light'});
  await page.setContent(`<style>
    body{--moo-color-surface:rgb(255,255,255)}
    body[data-ds-dark-theme]{--moo-color-surface:rgb(24,24,24)}
    article{background:var(--moo-color-surface)}
  </style><article>Employee detail theme fixture</article>`);
  await page.evaluate(()=>{
    const media=matchMedia('(prefers-color-scheme: dark)');
    // dsh resolves the native theme asynchronously after the browser media query changes.
    // This deliberate presenter delay makes the stale-read race deterministic.
    media.addEventListener('change',event=>setTimeout(()=>{
      document.body.toggleAttribute('data-ds-dark-theme',event.matches);
    },150));
  });
  const background=()=>page.locator('article').evaluate(node=>getComputedStyle(node).backgroundColor);
  await page.emulateMedia({colorScheme:'dark'});
  const staleDark=await background();
  await page.waitForFunction(()=>document.body.hasAttribute('data-ds-dark-theme'));
  assert.notEqual(await background(),staleDark,'Fixture must reproduce the delayed native theme');
  await page.emulateMedia({colorScheme:'light'});
  await page.waitForFunction(()=>!document.body.hasAttribute('data-ds-dark-theme'));
  assert.equal(await background(),staleDark,'The old light-after-dark comparison would time out');
  console.log('PASS deterministic reproduction: immediate dark sample equals the later light palette');

  assert.equal(typeof support.setNativeColorScheme,'function','Native theme changes must await the host presenter');
  await support.setNativeColorScheme(page,'dark');
  const dark=await background();
  assert.equal(await page.locator('body').getAttribute('data-ds-dark-theme'),'');
  await support.setNativeColorScheme(page,'light');
  const light=await background();
  assert.equal(await page.locator('body').getAttribute('data-ds-dark-theme'),null);
  assert.notEqual(dark,light,'Theme sampling must observe two actually applied palettes');
  console.log('PASS awaited native presenter: dark/light sampling observes distinct applied palettes');
} finally {
  await browser.close();
}
