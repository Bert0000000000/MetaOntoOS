import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = name => readFile(new URL(`../src/framework/${name}`, import.meta.url), 'utf8');
const readSource = path => readFile(new URL(`../src/${path}`, import.meta.url), 'utf8');
const luminance = hex => {
  const channels = hex.match(/\w\w/g).map(value => Number.parseInt(value, 16) / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
};
const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

test('platform theme keeps the paper-and-ink palette in official light and dark overrides', async () => {
  const source = await read('theme.ts');
  assert.match(source, /ctx\.theme\.overrideTokens\('@metaontoos\/platform-frontend', overrides\)/);
  for (const [name, light, dark] of [
    ['accent', '#24231f', '#ece5d8'],
    ['accentHover', '#11110f', '#faf4e9'],
    ['onAccent', '#ffffff', '#1b1915'],
    ['wash', '#f5f4ef', '#111110'],
    ['shell', '#faf9f6', '#151412'],
    ['surface', '#ffffff', '#1b1a18'],
    ['border', '#e8e5de', '#322f29'],
  ]) {
    assert.ok(source.includes(`const ${name} = modes('${light}', '${dark}');`), `${name} palette drifted`);
  }
  for (const binding of [
    "'--dsw-alias-bg-base': wash",
    "'--dsw-specific-sidebar-fill': shell",
    "'--dsw-alias-bg-layer-1': surface",
    "'--dsw-alias-button-primary-fill': accent",
    "'--dsw-alias-button-primary-hover': accentHover",
    "'--dsw-alias-label-primary-foreground': onAccent",
    "'--dsw-alias-state-business-primary': accent",
    "'--dsw-alias-state-business-tertiary': accentSoft",
    "'--dsw-alias-label-primary': modes('#24231f', '#f4f1e9')",
    "'--dsw-alias-state-success-primary': modes('#177550', '#7cc8a3')",
    "'--dsw-alias-state-warn-primary': modes('#98560d', '#e6ae6d')",
    "'--dsw-alias-state-error-primary': modes('#b83a42', '#f09aa1')",
  ]) {
    assert.ok(source.includes(binding), `official token mapping missing: ${binding}`);
  }
  const css = await read('theme.css');
  for (const fallback of [
    '--moo-color-canvas: var(--dsw-alias-bg-module-platform, #f5f4ef)',
    '--moo-color-surface: var(--dsw-alias-bg-layer-1, #fff)',
    '--moo-color-text: var(--dsw-alias-label-primary, #24231f)',
    '--moo-color-muted: var(--dsw-alias-label-tertiary, #6e695f)',
    '--moo-color-accent: var(--dsw-alias-state-business-primary, #24231f)',
    '--moo-color-accent-hover: var(--dsw-alias-button-primary-hover, #11110f)',
    '--moo-color-danger: var(--dsw-alias-state-error-primary, #b83a42)',
  ]) {
    assert.ok(css.includes(fallback), `fallback token drifted: ${fallback}`);
  }
  for (const [label, foreground, background] of [
    ['light primary on white', '#24231f', '#ffffff'],
    ['light secondary on canvas', '#56534c', '#f5f4ef'],
    ['light tertiary on white', '#6e695f', '#ffffff'],
    ['light tertiary on canvas', '#6e695f', '#f5f4ef'],
    ['light action label', '#ffffff', '#24231f'],
    ['dark primary on surface', '#f4f1e9', '#1b1a18'],
    ['dark secondary on canvas', '#d0cabd', '#111110'],
    ['dark tertiary on surface', '#a8a295', '#1b1a18'],
    ['dark action label', '#1b1915', '#ece5d8'],
  ]) {
    assert.ok(contrast(foreground, background) >= 4.5, `${label} must meet WCAG AA for normal text`);
  }
});

test('warm-paper skin is bundled after legacy styles and stays scoped to MetaOntoOS', async () => {
  const client = await readSource('client.tsx');
  assert.match(client, /import workbenchThemeStyles from '\.\/framework\/workbench-theme\.css';/);
  assert.match(client, /import platformNavigationStyles from '\.\/framework\/platform-navigation\.css';/);
  assert.match(client, /style\.textContent = [\s\S]*\+ applicationStyles \+ '\\n' \+ workbenchThemeStyles \+ '\\n' \+ platformNavigationStyles;/);
  const css = await read('workbench-theme.css');
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(withoutComments, /!important/, 'theme must cascade without force flags');
  assert.doesNotMatch(withoutComments, /--dsw-/, 'owned skin must consume --moo-* aliases, not native DSH variables directly');
  assert.doesNotMatch(withoutComments, /#[0-9a-f]{3,8}\b/i, 'owned components must consume semantic tokens so dark mode follows them');
  assert.doesNotMatch(withoutComments, /data-ds-(?!dark-theme)/, 'must not select other DSH-owned theme attributes');
  assert.match(css, /--moo-radius-card:\s*16px/);
  assert.match(css, /--moo-radius-control:\s*10px/);
  assert.match(css, /:where\(\[data-metaontoos-main\]\)/);
  assert.match(css, /\.moo-application\s*\{[\s\S]*?background:\s*transparent;/);
  assert.match(css, /\.moo-application button\s*\{[\s\S]*?border-radius:\s*var\(--moo-radius-control\)/);
  assert.match(css, /\.moo-app-actions button:last-child:not\(:disabled\)\s*\{[\s\S]*?background:\s*var\(--moo-color-accent\)/);
  assert.match(css, /body\[data-ds-dark-theme\]\s*\{[\s\S]*?--moo-shadow-card:/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?transition:\s*none;/);
});

test('skin leaves DSH package ownership and runtime hooks untouched', async () => {
  const client = await readSource('client.tsx');
  const theme = await read('theme.ts');
  assert.doesNotMatch(client, /@deepseek-ai\/dsh[^\n]*\.css/, 'no DSH internal stylesheet imports');
  assert.match(theme, /ctx\.theme\.overrideTokens\('@metaontoos\/platform-frontend', overrides\)/);
  assert.match(theme, /ctx\.on\('theme\/change', schedule\)/);
  assert.match(theme, /style\.dataset\.metaontoosPlatformTheme = ''/);
});
