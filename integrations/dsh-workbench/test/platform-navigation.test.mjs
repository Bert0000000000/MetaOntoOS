import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const readFramework = name => readFile(new URL(`../src/framework/${name}`, import.meta.url), 'utf8');
const readSource = name => readFile(new URL(`../src/${name}`, import.meta.url), 'utf8');

const luminance = hex => {
  const channels = hex.match(/\w\w/g).map(value => Number.parseInt(value, 16) / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
};
const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

test('primary navigation exposes all six owned centers in a stable order with accessible state', async () => {
  const source = await readFramework('PlatformNavigation.tsx');
  const expected = [
    ['HOME', '首页', 'home'],
    ['ONTO', '本体中心', 'ontology'],
    ['DATA', '数据中心', 'data'],
    ['AI', 'AI 中心', 'ai'],
    ['APP', '应用中心', 'app'],
    ['SHARED', '共享配置', 'settings'],
  ];
  let cursor = -1;
  for (const [id, label, icon] of expected) {
    const line = `{ id: '${id}', label: '${label}', icon: '${icon}' }`;
    const position = source.indexOf(line);
    assert.ok(position > cursor, `center ${id} missing or out of order`);
    cursor = position;
  }
  assert.match(source, /Object\.freeze\(\[/);
  assert.match(source, /<nav[^>]*aria-label="MetaOntoOS 工作台导航"[^>]*data-metaontoos-primary-nav>/);
  assert.match(source, /type="button"/);
  assert.match(source, /aria-current=\{current \? 'page' : undefined\}/);
  assert.match(source, /data-center-id=\{item\.id\}/);
  assert.match(source, /data-testid=\{item\.id === 'HOME' \? 'metaontoos-nav-home' : `metaontoos-center-\$\{item\.id\}`\}/);
  assert.match(source, /title=\{item\.label\}/);
  assert.match(source, /onClick=\{\(\) => onSelectCenter\(item\.id\)\}/);
  assert.match(source, /<PlatformIcon name=\{item\.icon as never\} size=\{16\} \/>/);
  assert.doesNotMatch(source, /新会话|新对话/, 'primary navigation must not add a second conversation entry');
});

test('home and the five centers share the owned navigation without touching DSH panels', async () => {
  const home = await readFramework('HomePage.tsx');
  const client = await readSource('client.tsx');
  const breadcrumb = home.indexOf('className="moo-home__breadcrumb"');
  const navigation = home.indexOf('<PlatformNavigation active="HOME" onSelectCenter={onSelectCenter} />');
  const actions = home.indexOf('className="moo-home__header-actions"');
  assert.ok(breadcrumb >= 0 && navigation > breadcrumb && actions > navigation, 'home nav must stay inside the owned header between breadcrumb and actions');
  assert.equal((home.match(/<PlatformNavigation /g) || []).length, 1);
  assert.match(client, /mainPages: \{ ONTO: PlatformOntology,SHARED:PlatformShared,AI:PlatformAi,DATA:PlatformData,APP:PlatformApplication \}, prototypeMode: false,/);
  assert.match(client, /framePage: \(center: string, Page: React\.ComponentType<\{ sessionId\?: string \}>\) => framedCenter\(center as Exclude<PlatformCenterId, 'HOME'>, Page\)/);
  assert.equal((client.match(/<PlatformCenterFrame /g) || []).length, 1, 'framing happens once at registration, leaving feature page contracts intact');
  assert.match(client, /return <PlatformCenterFrame center=\{center\} onSelectCenter=\{selectCenter\}><Page \{\.\.\.props\} \/><\/PlatformCenterFrame>;/);
  assert.match(client, /function PlatformData\(\)[\s\S]*?return <WorkbenchUIProvider/);
  assert.match(client, /onSelectCenter=\{selectCenter\}/);
  assert.match(client, /if \(id === 'HOME'\) \{ ctx\.layout\.selectPanel\(HOME\); return; \}/);
  assert.match(client, /ctx\.layout\.selectPanel\(`metaontoos-center-\$\{id\}` as MainPanelId\)/);
  assert.doesNotMatch(home + client, /PlatformCenterFrame[^\n]*center="HOME"/);
});

test('platform centers and home stay in the top navigation while feature shortcuts use native sidebar rows', async () => {
  const client = await readSource('client.tsx');
  assert.match(client, /SIDEBAR_ENTRIES\.map\(entry => ctx\.slots\.register\(\{\s*name: 'sidebar\.panellist', id: featurePanelId\(entry\.id\), order: entry\.order, label: entry\.label,/, 'only the feature catalogue may supply native sidebar rows');
  assert.doesNotMatch(client, /name: 'sidebar\.panellist',[^}]*metaontoos-center-/, 'platform centers must not be re-listed as native sidebar rows');
  assert.doesNotMatch(client, /featurePanelId\(['"](?:home|ontology|data|ai|application|shared|ONTO|DATA|AI|APP|SHARED)['"]\)/i, 'home and centers are not feature panel ids');
  assert.doesNotMatch(client, /sidebar\.session\.action/, 'workbench centers stay in the top navigation instead of replacing the native sidebar session slot');
  assert.match(client, /ctx\.slots\.register\(\{ name: 'main', key: HOME \}, PlatformHome\)/, 'the platform home panel itself must remain registered');
  assert.match(client, /ctx\.slots\.register\(\{ name: 'sidebar\.footer\.action', id: 'metaontoos-account'/);
  assert.match(client, /<button type="button" className="moo-sidebar-footer-action" data-testid="metaontoos-home"[^\n]*aria-label="返回平台首页与账户">/, 'the sidebar account row is the persistent home entry, including while a native DSH session is active');
});

test('production only registers the right-rail module tabs and omits duplicate sidebar centers', async () => {
  const client = await readSource('client.mjs');
  assert.equal((client.match(/ctx\.slots\.inject\('sidebar\.panellist'/g) || []).length, 1, 'only the prototype branch may register sidebar center entries');
  const registration = client.indexOf("ctx.slots.inject('sidebar.panellist'");
  assert.ok(registration > 0);
  const precondition = client.slice(Math.max(0, registration - 160), registration);
  assert.match(precondition, /if \(prototypeMode\) \{[\s\S]*$/, 'sidebar center entries must stay behind prototypeMode');
  assert.match(client, /if \(prototypeMode\) \{\s*ctx\.effect\(\(\) => ctx\.slots\.inject\('sidebar\.panellist'/);
  assert.match(client, /ctx\.sidebarRightTabs\.register\(\{ id, kind, keepMounted: true/);
  assert.match(client, /ctx\.sidebarRight\.registerCloseHandler\(kind/);
  assert.match(client, /export function apply\(ctx, \{ mainPages = \{\}, prototypeMode = true, framePage = [\s\S]*?\} = \{\}\)/);
  assert.match(client, /const RawPage = mainPages\[center\.id\];\s*const Page = RawPage && framePage \? framePage\(center\.id, RawPage\) : RawPage;/);
});

test('navigation skin stays scoped to MetaOntoOS, supports dark mode and compacts before overlap', async () => {
  const css = await readFramework('platform-navigation.css');
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(withoutComments, /!important/);
  assert.doesNotMatch(withoutComments, /--dsw-/, 'skin consumes --moo-* aliases rather than DSH variables');
  assert.doesNotMatch(withoutComments, /data-ds-(?!dark-theme)/, 'only the documented dark-theme attribute may be read');
  assert.doesNotMatch(withoutComments, /dsh-client|data-shell-overlay|\.ds-|conversation/i);
  assert.doesNotMatch(withoutComments, /^\s*(?:header|aside|button|nav)(?=[\s.{:#]|$)/m, 'no bare element selectors');
  assert.match(withoutComments, /\.moo-platform-nav-button\[aria-current="page"\]/);
  assert.match(withoutComments, /body\[data-ds-dark-theme\] \.moo-platform-nav/);
  assert.match(withoutComments, /@container \(max-width: 1250px\)/);
  assert.match(withoutComments, /@container \(max-width: 1119px\)/);
  assert.match(withoutComments, /@container \(max-width: 760px\)/);
  assert.match(withoutComments, /@container \(max-width: 720px\)/);
  assert.match(withoutComments, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?transition: none;/);
  for (const [label, foreground, background] of [
    ['light idle', '#56534c', '#efede8'],
    ['light active', '#24231f', '#ffffff'],
    ['dark idle', '#c9c2b4', '#24221e'],
    ['dark active', '#1b1915', '#ece5d8'],
  ]) {
    assert.ok(contrast(foreground, background) >= 4.5, `${label} must meet WCAG AA for normal text`);
  }
});
