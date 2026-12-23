import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

// Regression coverage for the formal studio's wide layout and runtime theme adapter.
// The v4 prototype snapshot (`demo-document.ts`) stays generated; `studio-document.ts`
// rewrites its embedded stylesheet and maps v4 root tokens onto `--moo-color-*` roles.
const integrationRequire = createRequire(new URL('../../../../integrations/dsh-workbench/package.json', import.meta.url));
const bundle = integrationRequire('esbuild').buildSync({
  stdin: {
    contents: "export {buildStudioDocument,STUDIO_READ_ONLY_GUARD,themeStudioCss,studioThemedColor,STUDIO_THEME_ALIASES} from './features/ontology/kernel/studio/studio-document.ts';",
    resolveDir: fileURLToPath(new URL('../src', import.meta.url)),
    loader: 'ts',
  },
  bundle: true, platform: 'node', format: 'cjs', write: false,
});
const compiled = {exports: {}};
new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(createRequire(import.meta.url), compiled, compiled.exports);
const {buildStudioDocument, STUDIO_READ_ONLY_GUARD, themeStudioCss, studioThemedColor, STUDIO_THEME_ALIASES} = compiled.exports;

const read = relative => readFileSync(new URL(relative, import.meta.url), 'utf8');

test('formal studio removes centered 1320px view and lifecycle columns fill available width', () => {
  const studio = buildStudioDocument(null, false);
  assert.match(studio, /#view\{max-width:none;width:100%;margin-left:0;margin-right:0\}/);
  assert.ok(studio.indexOf('#view{max-width:none;width:100%') > studio.indexOf('</style>'), 'override style must follow the generated prototype stylesheet');

  const lifecycle = read('../src/features/ontology/kernel/ontology-lifecycle-studio.css');
  assert.match(lifecycle, /\.ols-catalog,\.ols-workspace\{[^}]*width:100%;max-width:none;margin:0\}/);
  assert.doesNotMatch(lifecycle, /max-width:1360px/);
  assert.doesNotMatch(lifecycle, /\.ols-main\{[^}]*max-width/);
  // Narrow screens still collapse the workspace into one column.
  assert.match(lifecycle, /@media \(max-width:760px\)\{[\s\S]*?\.ols-domains,\.ols-domain-view-grid,\.ols-search-grid,\.ols-domain-list\{grid-template-columns:1fr\}/);
  assert.match(lifecycle, /@media \(max-width:760px\)\{[\s\S]*?\.ols-split\{grid-template-columns:1fr\}/);
});

test('studio studio root fills the host section without double composer clearance', () => {
  const lifecycle = read('../src/features/ontology/kernel/ontology-lifecycle-studio.css');
  // `.ols` must grow as a flex child of the host section; otherwise it can stay
  // at its intrinsic/content height inside the full-height workbench shell.
  assert.match(lifecycle, /\.ols\{[^}]*flex:1 1 auto;[^}]*height:100%;[^}]*min-height:0;[^}]*overflow:hidden/);
  // The host page already reserves the composer band; the generic
  // `[data-metaontoos-composer-scroll]::after` spacer would reserve a second
  // band inside the studio section (356px blank at 1000px viewport height).
  assert.match(lifecycle, /\.ontology-center-page>section\[data-metaontoos-composer-scroll\]:has\(>\.ols\)::after\{content:none;display:none\}/);
});

test('generated v4 stylesheet consumes only theme roles outside root token definitions', () => {
  const studio = buildStudioDocument(null, false);
  const styles = [...studio.matchAll(/<style([^>]*)>([\s\S]*?)<\/style>/gi)];
  assert.equal(styles.length, 2, 'prototype stylesheet plus injected overrides');
  const css = styles[0][2];
  const rootEnd = css.indexOf('}');
  assert.ok(rootEnd > 0 && css.slice(0, rootEnd).includes('--accent: #5e57d8'));
  const transformed = css.slice(rootEnd + 1);
  // Only explicit var() fallbacks (white text or mask) may still carry a literal.
  const withoutFallbacks = transformed
    .replace(/var\(--moo-color-[a-z-]+,[^)]+\)/g, 'var(--theme-role)');
  assert.doesNotMatch(withoutFallbacks, /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/, 'hard-coded palette colors must be rewritten to theme roles');
  assert.ok((transformed.match(/--moo-color-[a-z-]+/g) ?? []).length > 150, 'theme roles must be actively consumed');
  assert.equal((css.match(/\{/g) ?? []).length, (css.match(/\}/g) ?? []).length, 'rewrite keeps braces balanced');
  for (const selector of ['body', '.btn-primary', '@media', '@keyframes']) assert.ok(css.includes(selector), `prototype selector ${selector} must survive`);
  assert.ok(styles[1][2].includes('--accent:var(--moo-color-accent)'));
  assert.ok(styles[1][2].includes('--bg:var(--moo-color-canvas)'));
  assert.ok(styles[1][2].includes('--blue:var(--moo-color-accent)'));
  assert.ok(styles[1][2].includes('--shadow-card:0 10px 28px color-mix'));
  assert.ok(STUDIO_THEME_ALIASES.includes('--danger-soft:var(--moo-color-danger-soft)'));
});

test('formal lifecycle studio consumes only host theme roles outside its token defaults', () => {
  const lifecycle = read('../src/features/ontology/kernel/ontology-lifecycle-studio.css');
  const rootStart = lifecycle.indexOf('.ols{');
  const rootEnd = lifecycle.indexOf('}', rootStart);
  assert.ok(rootStart >= 0 && rootEnd > rootStart, 'lifecycle token block must exist');
  const root = lifecycle.slice(rootStart, rootEnd);
  const rest = lifecycle.slice(rootEnd + 1);
  // The light hex values are only fallbacks; every rendered color must follow the host theme.
  assert.doesNotMatch(rest, /#[0-9a-fA-F]{3,8}\b|rgba?\(/, 'lifecycle rules outside token defaults must not hard-code a palette');
  assert.ok(lifecycle.includes('color:var(--ols-text);background:var(--ols-canvas)'));
  for (const role of ['text', 'muted', 'dim', 'border', 'border-strong', 'surface', 'surface-soft', 'canvas', 'accent', 'accent-hover', 'accent-soft', 'accent-line', 'on-accent', 'mask', 'hover', 'success', 'success-soft', 'warning', 'warning-soft', 'danger', 'danger-soft']) {
    assert.ok(root.includes(`var(--moo-color-${role},`), `lifecycle must map ${role} to --moo-color-${role}`);
  }
  // Every role referenced by the lifecycle studio is defined by the host palette
  // and forwarded into embedded frames by the platform theme adapter.
  const themeCss = read('../../../../integrations/dsh-workbench/src/framework/theme.css');
  const themeTs = read('../../../../integrations/dsh-workbench/src/framework/theme.ts');
  const referenced = [...new Set([...root.matchAll(/--moo-color-([a-z-]+)/g)].map(match => match[1]))];
  for (const role of referenced) {
    assert.ok(themeCss.includes(`--moo-color-${role}:`), `theme.css must define --moo-color-${role}`);
    assert.ok(themeTs.includes(`'${role}'`), `theme.ts must forward role ${role} to studio frames`);
  }
});

test('filled studio buttons keep on-accent text above the generic button color reset', () => {
  const lifecycle = read('../src/features/ontology/kernel/ontology-lifecycle-studio.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(lifecycle, /\.ols button,[^{]*\{font:inherit;color:inherit\}/);
  // Regression: `.ols button{color:inherit}` (one class + one type) outranked the
  // single-class `.ols-btn--primary` / `.ols-btn--danger-solid` rules, so filled
  // buttons inherited the page ink and became unreadable in light and dark palettes.
  const rule = lifecycle.match(/([^{}]+)\{color:var\(--ols-on-accent\)\}/g)?.find(entry => entry.includes('.ols-btn--primary'));
  assert.ok(rule, 'filled studio buttons need an explicit on-accent color rule');
  const [selectorText] = rule.split('{');
  const specificity = (selector) => {
    const classes = (selector.match(/\.[a-zA-Z_][\w-]*/g) ?? []).length;
    const types = (selector.replace(/\.[a-zA-Z_][\w-]*/g, '').match(/\b(button|input|select|textarea|a)\b/g) ?? []).length;
    return classes * 100 + types;
  };
  for (const selector of selectorText.split(',').map(value => value.trim())) {
    assert.ok(specificity(selector) > specificity('.ols button'), `${selector} must outrank the generic reset`);
  }
  assert.ok(lifecycle.indexOf(rule) > lifecycle.indexOf('.ols button,.ols input,.ols select,.ols textarea{font:inherit;color:inherit}'));
  assert.ok(rule.includes('.ols-btn--danger-solid') || lifecycle.includes('.ols-btn--danger-solid{color:var(--ols-on-accent)'), 'solid danger buttons also need the on-accent color');
  assert.match(lifecycle, /\.ols-btn--primary\{[^}]*background:linear-gradient\(135deg,var\(--ols-accent\),var\(--ols-accent-strong\)\)/);
});

test('role mapping covers neutral layers, semantic states, accents, overlays and fills', () => {
  const expect = (token, prop, needle, gradient = false) => {
    const mapped = studioThemedColor(token, prop, gradient);
    assert.ok(mapped, `${token} should parse`);
    assert.ok(mapped.includes(needle), `${token}/${prop} -> ${mapped}`);
  };
  expect('#ffffff', 'background', '--moo-color-surface');
  expect('#f9fafc', 'background', '--moo-color-surface-soft');
  expect('#e3e6f2', 'background', 'color-mix');
  expect('#717b8d', 'color', '--moo-color-muted');
  expect('#202432', 'color', '--moo-color-text');
  expect('#fff', 'color', '--moo-color-on-accent');
  expect('#e2e5f0', 'stroke', '--moo-color-border');
  expect('#bfc5d4', 'border-top', '--moo-color-border-strong');
  expect('#6d66e8', 'background', '--moo-color-accent', true);
  expect('#4b43bf', 'background', '--moo-color-accent-hover', true);
  expect('#4b43bf', 'background', '--moo-color-accent-hover');
  expect('#eeedfc', 'background', '--moo-color-accent-soft');
  expect('#dcd9fa', 'border-color', '--moo-color-accent-line');
  expect('#27745a', 'background', '--moo-color-success');
  expect('#edf7f2', 'background', '--moo-color-success-soft');
  expect('#b45309', 'border-color', '--moo-color-warning');
  expect('#be123c', 'color', '--moo-color-danger');
  expect('#fef7f7', 'background', '--moo-color-danger-soft');
  expect('#556077', 'fill', '--moo-color-text-secondary');
  expect('#fff', 'fill', '--moo-color-on-accent');
  expect('rgb(30 35 55 / 6%)', 'box-shadow', '--moo-color-mask');
  expect('rgb(22 27 43 / 34%)', 'background', '--moo-color-mask');
  expect('rgb(238 237 252 / 60%)', 'background', '--moo-color-accent-soft');
  expect('rgb(94 87 216 / 10%)', 'background', '--moo-color-accent');
  expect('rgb(255 255 255 / 65%)', 'background', '--moo-color-surface');
});

test('runtime CSS rewrite preserves comments, strings, custom props, grids and multi-stop literals', () => {
  const css = `/* keep #fff comment */
:root{--brand:#123456}
.card{color:#202432;background:
  radial-gradient(1100px 420px at 88% -12%, rgb(94 87 216 / 10%) 0%, transparent 62%), #fff;
  border:1px solid #e7eaf1;box-shadow:0 1px 2px rgb(30 35 55 / 6%), 0 8px 20px rgb(30 35 55 / 10%);
  content:"#fff rgb(1 2 3)";--local:#abcdef}
@media(max-width:600px){.card{color:#717b8d}}
@keyframes pulse{from{background:#5e57d8}to{background:#4b43bf}}`;
  const out = themeStudioCss(css);
  assert.ok(out.includes('/* keep #fff comment */'));
  assert.ok(out.includes(':root{--brand:#123456}'));
  assert.ok(out.includes('--local:#abcdef'));
  assert.ok(out.includes('content:"#fff rgb(1 2 3)"'));
  assert.match(out, /radial-gradient\(1100px 420px at 88% -12%, color-mix\(in srgb,var\(--moo-color-accent,var\(--accent\)\) 10%,transparent\) 0%, transparent 62%\), var\(--moo-color-surface/);
  assert.match(out, /box-shadow:0 1px 2px color-mix\(in srgb,var\(--moo-color-mask,rgb\(22 27 43 \/ 32%\)\) 24%,transparent\), 0 8px 20px color-mix\(in srgb,var\(--moo-color-mask,rgb\(22 27 43 \/ 32%\)\) 40%,transparent\)/);
  assert.match(out, /@media\(max-width:600px\)\{\.card\{color:var\(--moo-color-muted/);
  assert.match(out, /@keyframes pulse\{from\{background:var\(--moo-color-accent/);
  assert.doesNotMatch(out, /#e7eaf1|#5e57d8|#4b43bf|rgb\(30 35 55/);
});

test('read-only banner follows theme roles instead of fixed light colors', () => {
  assert.ok(STUDIO_READ_ONLY_GUARD.includes('--moo-color-warning-soft'));
  assert.ok(STUDIO_READ_ONLY_GUARD.includes('--moo-color-text'));
  assert.ok(!STUDIO_READ_ONLY_GUARD.includes('background:#fff7e6'));
  const readOnly = buildStudioDocument(JSON.stringify({}), true);
  assert.ok(readOnly.includes('oks-readonly-guard'));
  assert.ok(readOnly.includes('id="oks-theme-overrides"'));
});

test('host theme adapter binds the v4 studio srcdoc frame and forwards theme roles only', () => {
  const component = read('../src/features/ontology/kernel/OntologyKernelStudio.tsx');
  assert.match(component, /<iframe[^>]*key=\{epoch\}[^>]*name="metaontoos:ontology-studio"[^>]*srcDoc=\{srcDoc\}[^>]*sandbox="allow-scripts allow-same-origin/);
  const themeTs = read('../../../../integrations/dsh-workbench/src/framework/theme.ts');
  assert.ok(themeTs.includes('iframe[name="metaontoos:ontology-studio"]'), 'iframes are discovered by their stable opt-in name');
  assert.ok(themeTs.includes("frame.name === 'metaontoos:ontology-studio' && frame.hasAttribute('srcdoc')"), 'only the srcdoc studio opts into the studio bridge');
  assert.ok(themeTs.includes("frame.name === 'metaontoos:ontology-studio' ? 'studio'"), 'studio frames use the studio style variant');
  assert.ok(themeTs.includes("record.kind === 'studio'\n          ? `${css}\\n:root[data-metaontoos-theme]{--metaontoos-platform-theme:1}`"), 'studio receives tokens without legacy module overrides');
  assert.ok(themeTs.includes("record.doc.documentElement.setAttribute('data-metaontoos-theme', scheme)"), 'studio root receives the active color scheme');
  assert.ok(themeTs.includes("attributeFilter: ['style', 'data-ds-dark-theme']"), 'native palette changes resync frame tokens');

  const kernelCss = read('../src/features/ontology/kernel/ontology-kernel-studio.css');
  assert.match(kernelCss, /\.oks-frame\{[^}]*width:100%;[^}]*height:100%;/);
  assert.ok(kernelCss.includes('background:var(--moo-color-canvas,') && kernelCss.includes('color:var(--moo-color-text,'));
  // Every literal colour in the shell CSS is a fallback inside var(--moo-color-*).
  assert.doesNotMatch(kernelCss.replace(/var\(--moo-color-[a-z-]+,[^)]+\)/g, 'var(--theme-role)'), /#[0-9a-fA-F]{3,8}\b|rgba?\(/);
});
