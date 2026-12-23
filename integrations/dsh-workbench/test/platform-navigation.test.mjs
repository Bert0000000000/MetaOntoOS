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

test('sidebar navigation exposes two owned groups in a stable order without a home entry', async () => {
  const source = await readFramework('PlatformNavigation.tsx');
  assert.match(source, /type PlatformCenterId = 'HOME' \| 'ONTO' \| 'DATA' \| 'AI' \| 'APP' \| 'SHARED';/);
  assert.match(source, /interface PlatformNavigationItem \{\s*id: PlatformModuleId;/, 'grouped entries must not be able to hold HOME');
  const expected = [
    ['workbench', '业务工作台', [['ONTO', '本体中心', 'ontology'], ['DATA', '数据中心', 'data'], ['AI', 'AI 中心', 'ai'], ['APP', '应用中心', 'app']]],
    ['platform', '平台管理', [['SHARED', '共享配置', 'settings']]],
  ];
  let cursor = -1;
  for (const [groupId, label, items] of expected) {
    const groupLine = `id: '${groupId}',\n    label: '${label}',`;
    const groupPosition = source.indexOf(groupLine);
    assert.ok(groupPosition > cursor, `group ${groupId} missing or out of order`);
    cursor = groupPosition;
    for (const [id, itemLabel, icon] of items) {
      const line = `Object.freeze({ id: '${id}', label: '${itemLabel}', icon: '${icon}' })`;
      const position = source.indexOf(line, cursor);
      assert.ok(position > cursor, `center ${id} missing or out of order in group ${groupId}`);
      cursor = position;
      assert.ok(groupPosition < position, `center ${id} must stay inside group ${groupId}`);
    }
  }
  assert.match(source, /Object\.freeze\(\[/);
  assert.match(source, /<nav className="moo-sidebar-nav" aria-label="MetaOntoOS 工作台导航" data-metaontoos-primary-nav data-wide=\{wide\}>/);
  assert.match(source, /role="group" aria-label=\{group\.label\} data-sidebar-group=\{group\.id\}/);
  assert.match(source, /<div className="moo-sidebar-nav__caption" aria-hidden="true">\{group\.label\}<\/div>/);
  assert.match(source, /type="button"/);
  assert.match(source, /const current = activePanelId === `metaontoos-center-\$\{item\.id\}`;/);
  assert.match(source, /aria-current=\{current \? 'page' : undefined\}/);
  assert.match(source, /data-center-id=\{item\.id\}/);
  assert.match(source, /data-testid=\{`metaontoos-center-\$\{item\.id\}`\}/);
  assert.match(source, /title=\{item\.label\}/);
  assert.match(source, /onClick=\{\(\) => onSelectCenter\(item\.id\)\}/);
  assert.match(source, /<PlatformIcon name=\{item\.icon as never\} size=\{16\} \/>/);
  assert.doesNotMatch(source, /id: 'HOME'/, 'HOME must not be an item of the grouped sidebar menu');
  assert.doesNotMatch(source, /metaontoos-nav-home/);
  assert.doesNotMatch(source.slice(0, source.indexOf('export function PlatformSidebarNavigation')), /新会话|新对话/, 'sidebar menu must not add a second conversation entry');
});

test('the menu rides the documented sidebar.session.action HOC and forwards native children once', async () => {
  const navigation = await readFramework('PlatformNavigation.tsx');
  const layer = navigation.slice(navigation.indexOf('export function PlatformSidebarSlotLayer'), navigation.indexOf('export function PlatformCenterFrame'));
  assert.match(layer, /<div className="moo-sidebar-slot" data-wide=\{wide\} data-metaontoos-sidebar>/);
  assert.match(layer, /<div className="moo-sidebar-slot__native">\{children\}<\/div>/);
  assert.match(layer, /<PlatformSidebarNavigation activePanelId=\{activePanelId\} wide=\{wide\} onSelectCenter=\{onSelectCenter\} \/>/);
  assert.equal((layer.match(/\{children\}/g) || []).length, 1, 'host children must be rendered exactly once, untouched');
  assert.ok(layer.indexOf('{children}') < layer.indexOf('<PlatformSidebarNavigation'), 'MetaOntoOS menu follows the native New-session row');

  const client = await readSource('client.tsx');
  assert.match(client, /function SidebarSessionAction\(\{ wide, children, usePanelInfo \}: \{/);
  assert.match(client, /const activePanelId = usePanelInfo\(info => info\.activePanelId\);/);
  assert.match(client, /return <PlatformSidebarSlotLayer wide=\{wide\} activePanelId=\{activePanelId\} onSelectCenter=\{selectCenter\}>\{children\}<\/PlatformSidebarSlotLayer>;/);
  assert.equal((client.match(/ctx\.slots\.inject\('sidebar\.session\.action'/g) || []).length, 1);
  assert.match(client, /ctx\.effect\(\(\) => ctx\.slots\.inject\('sidebar\.session\.action', \(\) => ctx\.slots\.register\(\{ name: 'sidebar\.session\.action', id: 'metaontoos-sidebar-nav', order: 0 \}, SidebarSessionAction\)\)\);/);
  assert.equal((client.match(/\bSidebarSessionAction\b/g) || []).length, 2, 'one declaration and one registration');
  assert.doesNotMatch(client, /ctx\.slots\.inject\('sidebar\.panellist'/, 'no separate DSH panel-list entries are injected');
  assert.doesNotMatch(client, /metaontoos-nav-home/);
  assert.match(client, /if \(id === 'HOME'\) \{ ctx\.layout\.selectPanel\(HOME\); return; \}/);
  assert.match(client, /ctx\.layout\.selectPanel\(`metaontoos-center-\$\{id\}` as MainPanelId\)/);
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

test('home keeps only its breadcrumb and actions; center frames own the way back', async () => {
  const home = await readFramework('HomePage.tsx');
  assert.doesNotMatch(home, /PlatformNavigation|platformSidebarGroups|moo-sidebar-nav|metaontoos-primary-nav/);
  assert.match(home, /className="moo-home moo-home--graph" data-testid="platform-home"/);
  assert.match(home, /className="moo-home__breadcrumb"/);
  assert.match(home, /className="moo-home__header-actions"/);
  assert.ok(home.indexOf('moo-home__breadcrumb') < home.indexOf('moo-home__header-actions'));

  const navigation = await readFramework('PlatformNavigation.tsx');
  const frame = navigation.slice(navigation.indexOf('export function PlatformCenterFrame'));
  assert.match(frame, /<div className=\{`moo-platform-frame moo-platform-frame--\$\{center\.toLowerCase\(\)\}`\} data-platform-frame=\{center\}>/);
  assert.match(frame, /<nav className="moo-platform-frame__crumbs" aria-label="面包屑导航">/);
  assert.match(frame, /<button type="button" className="moo-platform-frame__home" data-testid="metaontoos-home" title="返回平台首页" onClick=\{\(\) => onSelectCenter\('HOME'\)\}>/);
  assert.match(frame, /<span>平台首页<\/span>/);
  assert.match(frame, /<span className="moo-platform-frame__separator" aria-hidden="true">\/<\/span>/);
  assert.match(frame, /<span className="moo-platform-frame__current" aria-current="page">\{centerLabel\(center\)\}<\/span>/);
  assert.equal((frame.match(/<PlatformSidebarNavigation/g) || []).length, 0, 'frames must not duplicate the sidebar menu');
  assert.match(navigation, /if \(id === 'HOME'\) return '平台首页';/);
  assert.ok(navigation.indexOf('platformSidebarGroups.map(group') > navigation.indexOf('export const platformSidebarGroups'));

  const client = await readSource('client.tsx');
  assert.equal((client.match(/<PlatformCenterFrame /g) || []).length, 1, 'framing happens once at registration, leaving feature page contracts intact');
  assert.match(client, /return <PlatformCenterFrame center=\{center\} onSelectCenter=\{selectCenter\}><Page \{\.\.\.props\} \/><\/PlatformCenterFrame>;/);
  assert.match(client, /framePage: \(center: string, Page: React\.ComponentType<\{ sessionId\?: string \}>\) => framedCenter\(center as Exclude<PlatformCenterId, 'HOME'>, Page\)/);
  assert.match(client, /mainPages: \{ ONTO: PlatformOntology,SHARED:PlatformShared,AI:PlatformAi,DATA:PlatformData,APP:PlatformApplication \}, prototypeMode: false,/);
  assert.doesNotMatch(client, /PlatformCenterFrame[^\n]*center="HOME"/);
});

test('navigation skin stays scoped to MetaOntoOS, supports dark mode, compacts to a rail and meets AA', async () => {
  const css = await readFramework('platform-navigation.css');
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(withoutComments, /!important/);
  assert.doesNotMatch(withoutComments, /--dsw-/, 'skin consumes --moo-* aliases rather than DSH variables');
  assert.doesNotMatch(withoutComments, /data-ds-(?!dark-theme)/, 'only the documented dark-theme attribute may be read');
  assert.doesNotMatch(withoutComments, /dsh-client|data-shell-overlay|\.ds-|conversation|data-row-key/i);

  const rules = [...withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(match => ({ selectors: match[1].trim(), body: match[2].trim() }));
  assert.ok(rules.length >= 20, 'stylesheet must expose real rules');
  for (const { selectors } of rules) {
    assert.ok(!selectors.startsWith('@'), `unexpected at-rule prelude parsed as selector: ${selectors}`);
    for (const raw of selectors.split(',').map(value => value.trim())) {
      assert.match(raw, /^(?:body\[data-ds-dark-theme\] )?\.moo-[a-z0-9_-]+/, `selector escapes the MetaOntoOS namespace: ${raw}`);
      const scoped = raw.replace(/^body\[data-ds-dark-theme\] /, '').replace(/\.moo-[a-z0-9_-]+/g, '');
      const residue = scoped
        .replace(/\[aria-current="page"\]|\[data-wide="false"\]|\[data-metaontoos-main\]/g, '')
        .replace(/:(?:hover|focus-visible)/g, '')
        .replace(/\s+/g, '').replace(/[>+]/g, '').replace(/svg/g, '');
      assert.equal(residue, '', `selector ${raw} contains parts outside the owned class namespace (residue: ${residue})`);
    }
  }
  const rule = (selector, body) => rules.some(entry => entry.selectors.split(',').map(value => value.trim()).includes(selector) && entry.body.includes(body));
  assert.ok(rule('.moo-sidebar-nav__item[aria-current="page"]', 'var(--moo-sidebar-active-bg)'));
  assert.ok(rule('body[data-ds-dark-theme] .moo-sidebar-nav', '--moo-sidebar-active-bg: color-mix(in srgb, var(--moo-color-accent, #ece5d8) 15%, transparent)'));
  assert.ok(rule('.moo-sidebar-slot[data-wide="false"] .moo-sidebar-nav__caption', 'display: none'), 'collapsed rail hides group captions');
  assert.ok(rule('.moo-sidebar-slot[data-wide="false"] .moo-sidebar-nav__label', 'display: none'), 'collapsed rail hides item labels');
  assert.ok(rule('.moo-sidebar-slot[data-wide="false"] .moo-sidebar-nav__item', 'width: 36px') && rule('.moo-sidebar-slot[data-wide="false"] .moo-sidebar-nav__item', 'height: 36px'), 'collapsed rail keeps 36px icon buttons');
  assert.match(withoutComments, /@container \(max-width: 720px\)/);
  assert.match(withoutComments, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?transition: none;/);
  assert.doesNotMatch(withoutComments, /center-id="HOME"|nav-home/);

  for (const [label, foreground, background] of [
    ['light idle', '#56534c', '#faf9f6'],
    ['light caption', '#6e695f', '#faf9f6'],
    ['light active', '#24231f', '#efede8'],
    ['light crumb', '#56534c', '#ffffff'],
    ['light crumb current', '#24231f', '#ffffff'],
    ['dark idle', '#d0cabd', '#151412'],
    ['dark caption', '#a8a295', '#151412'],
    ['dark active', '#f4f1e9', '#353330'],
    ['dark crumb', '#d0cabd', '#1b1a18'],
    ['dark crumb current', '#f4f1e9', '#1b1a18'],
  ]) {
    assert.ok(contrast(foreground, background) >= 4.5, `${label} must meet WCAG AA for normal text (${contrast(foreground, background).toFixed(2)}:1)`);
  }
});
