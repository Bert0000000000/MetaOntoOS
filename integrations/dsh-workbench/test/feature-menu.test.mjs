import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  FEATURE_BOUNDARY_COPY,
  FEATURE_GROUPS,
  FEATURE_PANEL_PREFIX,
  SIDEBAR_ENTRIES,
  SIDEBAR_FEATURES,
  featureById,
  featurePanelId,
  featureRequiresRedirect,
  featuresInGroup,
  groupById,
  isFeatureGroupStart,
} from '../src/feature-menu.mjs';

const readSource = name => readFile(new URL(`../src/${name}`, import.meta.url), 'utf8');
const readFramework = name => readFile(new URL(`../src/framework/${name}`, import.meta.url), 'utf8');
const readFrontend = path => readFile(new URL(`../../../frontend/packages/workbench/src/${path}`, import.meta.url), 'utf8');
const centerIds = ['HOME', 'ONTO', 'DATA', 'AI', 'APP', 'SHARED'];
const aiAreas = ['employees', 'knowledge', 'tasks'];

test('native sidebar catalogue follows the reference order and keeps platform centers in the top navigation', () => {
  assert.deepEqual(SIDEBAR_ENTRIES.map(entry => entry.label), [
    '我的任务', '我的会话',
    '任务', '质量', '项目', '知识库', '项目记忆',
    '发布', '托管环境',
    '交付效率', '用量',
    'Agent', '运行环境', '技能',
  ]);
  assert.equal(SIDEBAR_FEATURES.length, 14);
  assert.equal(FEATURE_GROUPS.length, 4);
  assert.equal(SIDEBAR_ENTRIES.length, 14);
  assert.equal(new Set(SIDEBAR_ENTRIES.map(entry => entry.id)).size, SIDEBAR_ENTRIES.length, 'row ids must be unique');
  assert.equal(SIDEBAR_ENTRIES.every(entry => SIDEBAR_FEATURES.includes(entry)), true, 'every clickable row must be a real feature entry');
  for (let index = 1; index < SIDEBAR_ENTRIES.length; index++) {
    assert.ok(SIDEBAR_ENTRIES[index - 1].order < SIDEBAR_ENTRIES[index].order, 'row order must be strict so the host never needs tie-breaking');
  }
  assert.equal(FEATURE_PANEL_PREFIX, 'metaontoos-feature-');
  assert.equal(featurePanelId('my-tasks'), 'metaontoos-feature-my-tasks');
  assert.equal(SIDEBAR_FEATURES.some(feature => feature.destination.kind === 'center'), false, 'centers must not be duplicated as feature destinations');
  const labels = new Set(SIDEBAR_ENTRIES.map(entry => entry.label));
  for (const label of ['首页', '本体中心', '数据中心', 'AI 中心', '应用中心', '共享配置']) {
    assert.equal(labels.has(label), false, `${label} stays exclusively in PlatformNavigation`);
  }
  for (const entry of SIDEBAR_ENTRIES) {
    assert.ok(entry.icon && entry.label && entry.id);
    assert.ok(Number.isInteger(entry.order));
  }
});

test('group captions match the reference sections and only the first row of a group paints one', () => {
  assert.deepEqual(FEATURE_GROUPS.map(group => group.label), ['开发', '发布', '洞察', 'Agent 管理']);
  const expected = {
    develop: ['任务', '质量', '项目', '知识库', '项目记忆'],
    release: ['发布', '托管环境'],
    insights: ['交付效率', '用量'],
    agent: ['Agent', '运行环境', '技能'],
  };
  assert.deepEqual(Object.keys(expected), FEATURE_GROUPS.map(group => group.id));
  for (const group of FEATURE_GROUPS) {
    const items = featuresInGroup(group.id);
    assert.deepEqual(items.map(feature => feature.label), expected[group.id]);
    assert.equal(groupById(group.id), group);
    for (const [index, feature] of items.entries()) {
      assert.equal(feature.group, group.id);
      assert.equal(isFeatureGroupStart(feature.id), index === 0, `${feature.label} caption marker must only appear on the group's first row`);
    }
  }
  for (const id of ['my-tasks', 'my-sessions']) assert.equal(isFeatureGroupStart(id), false, `${id} has no section caption`);
  assert.deepEqual(SIDEBAR_ENTRIES.filter(entry => entry.group).map(entry => entry.group), [
    'develop', 'develop', 'develop', 'develop', 'develop', 'release', 'release', 'insights', 'insights', 'agent', 'agent', 'agent',
  ]);
  assert.equal(groupById('missing'), undefined);
  assert.equal(featureById('missing'), undefined);
  assert.deepEqual(featuresInGroup('missing'), []);
});

test('only real workbench areas are linked and every other entry declares an honest boundary', () => {
  const validate = destination => {
    assert.ok(destination && typeof destination === 'object');
    switch (destination.kind) {
      case 'page': return;
      case 'sessions': return;
      case 'native': return;
      case 'ai': assert.ok(aiAreas.includes(destination.area)); return;
      case 'data': assert.equal(destination.area, 'issues'); return;
      case 'center': assert.ok(centerIds.includes(destination.center)); return;
      case 'feature': assert.ok(featureById(destination.id), `unknown feature destination ${destination.id}`); return;
      default: assert.fail(`unexpected destination kind ${destination.kind}`);
    }
  };
  for (const feature of SIDEBAR_FEATURES) validate(feature.destination);
  const destinationOf = id => featureById(id)?.destination;
  assert.deepEqual(destinationOf('my-sessions'), { kind: 'sessions' });
  assert.deepEqual(destinationOf('tasks'), { kind: 'ai', area: 'tasks' });
  assert.deepEqual(destinationOf('knowledge'), { kind: 'ai', area: 'knowledge' });
  assert.deepEqual(destinationOf('agents'), { kind: 'ai', area: 'employees' });
  assert.deepEqual(destinationOf('quality'), { kind: 'data', area: 'issues' });

  const wired = new Set(['my-sessions', 'tasks', 'knowledge', 'agents', 'quality']);
  const boundaryIds = SIDEBAR_FEATURES.filter(feature => !wired.has(feature.id)).map(feature => feature.id).sort();
  assert.deepEqual(Object.keys(FEATURE_BOUNDARY_COPY).sort(), boundaryIds, 'every unwired entry needs boundary copy and wired entries must not pretend to be unavailable');
  for (const [id, copy] of Object.entries(FEATURE_BOUNDARY_COPY)) {
    assert.ok(featureById(id));
    assert.equal(copy.state, '尚未接入');
    assert.ok(copy.summary.length >= 10);
    assert.ok(copy.detail.length >= 20);
    for (const action of copy.actions) {
      assert.ok(action.label.length > 0);
      validate(action.destination);
    }
  }
});

test('sidebar rows backed by an existing workbench area redirect instead of rendering an empty boundary', () => {
  const redirecting = SIDEBAR_FEATURES.filter(feature => featureRequiresRedirect(feature.id)).map(feature => feature.id);
  assert.deepEqual(redirecting, ['my-sessions', 'tasks', 'quality', 'knowledge', 'agents']);
  for (const id of Object.keys(FEATURE_BOUNDARY_COPY)) {
    assert.equal(featureRequiresRedirect(id), false, `${id} owns a boundary page and must render in place`);
  }
  assert.equal(featureRequiresRedirect('missing'), false);
});

test('every menu glyph is present in the platform icon set', async () => {
  const source = await readSource('icons.mjs');
  const start = source.indexOf('const shapes = {');
  const end = source.indexOf('export const PLATFORM_ICON_NAMES');
  assert.ok(start >= 0 && end > start);
  const icons = new Set([...source.slice(start, end).matchAll(/^\s{2}(?:'([^']+)'|([A-Za-z]+)):\s*\[/gm)].map(match => match[1] || match[2]));
  for (const entry of [...SIDEBAR_ENTRIES, ...SIDEBAR_FEATURES]) {
    assert.ok(icons.has(entry.icon), `missing icon ${entry.icon}`);
  }
  const expectedGlyphs = {
    'my-tasks': 'user', 'my-sessions': 'sparkles',
    tasks: 'list', quality: 'flask', projects: 'folder', knowledge: 'book', 'project-memory': 'brain',
    release: 'rocket', 'hosting-env': 'server',
    delivery: 'gauge', usage: 'bar-chart',
    agents: 'bot', runtime: 'terminal', skills: 'puzzle',
  };
  for (const [id, icon] of Object.entries(expectedGlyphs)) {
    assert.equal(featureById(id)?.icon, icon, `${id} must use the reference glyph`);
    assert.ok(icons.has(icon), `missing reference glyph ${icon}`);
  }
  for (const icon of ['arrow', 'chevron-right', 'message']) assert.ok(icons.has(icon), `missing page icon ${icon}`);
});

test('client registers native rows from the catalogue, wires pages and keeps the theme style suffix', async () => {
  const client = await readSource('client.tsx');
  assert.match(client, /import \{SIDEBAR_ENTRIES, featureById, featurePanelId, featureRequiresRedirect\} from '\.\/feature-menu\.mjs';/);
  assert.match(client, /import \{FeatureUnavailablePage,SessionsPage,featureIcon,type FeatureDestination,type SessionRow\} from '\.\/framework\/FeaturePages';/);
  assert.match(client, /import featurePagesStyles from '\.\/framework\/feature-pages\.css';/);
  assert.match(client, /\+ featurePagesStyles \+ '\\n' \+ applicationStyles \+ '\\n' \+ workbenchThemeStyles \+ '\\n' \+ platformNavigationStyles;/);
  assert.match(client, /SIDEBAR_ENTRIES\.map\(entry => ctx\.slots\.register\(\{\s*name: 'sidebar\.panellist', id: featurePanelId\(entry\.id\), order: entry\.order, label: entry\.label,/);
  assert.match(client, /featureIcon\(entry\.icon, entry\.id\)/, 'native row must use the marked icon factory');
  assert.match(client, /name: 'sidebar\.panellist\.trailing', id: featurePanelId\('my-sessions'\),\s*\}, MySessionsTrailing\)\)\);/);
  assert.match(client, /function MySessionsTrailing\(\{ wide \}: \{ wide: boolean \}\)/);
  assert.match(client, /if \(!user \|\| !wide\) return null;/);
  assert.match(client, /className="moo-feature-badge"/);
  assert.match(client, /toSessionRows\(snapshot\)\.length/);
  assert.doesNotMatch(client, /FeatureGroupPage|FeatureGroupTrailing|FeatureOverviewPanel/);
  assert.match(client, /ctx\.slots\.inject\('main', \(\) => SIDEBAR_ENTRIES\.map\(entry => \{/);
  assert.match(client, /if \(entry\.id === 'my-sessions'\) return ctx\.slots\.register\(\{ name: 'main', key: id \}, MySessionsPanel\);/);
  assert.match(client, /return ctx\.slots\.register\(\{ name: 'main', key: id \}, MySessionsPanel\)/);
  assert.match(client, /FeaturePanel featureId=\{entry\.id\}/);
  assert.match(client, /function navigateFeature\(destination: FeatureDestination\)/);
  assert.match(client, /const redirect = featureRequiresRedirect\(featureId\);/);
  assert.match(client, /if \(!redirect\) return;\s*const destination = featureById\(featureId\)\?\.destination as FeatureDestination \| undefined;/);
  assert.match(client, /if \(destination\) navigateFeature\(destination\);/);
  assert.match(client, /if \(!user \|\| redirect\) return <div aria-busy="true" \/>;/);
  assert.match(client, /case 'sessions': ctx\.layout\.selectPanel\(featurePanelId\('my-sessions'\) as MainPanelId\)/);
  assert.match(client, /case 'ai': setRequestedAiArea\(destination\.area\); ctx\.layout\.selectPanel\('metaontoos-center-AI' as MainPanelId\)/);
  assert.match(client, /case 'data': setRequestedDataArea\(destination\.area\); ctx\.layout\.selectPanel\('metaontoos-center-DATA' as MainPanelId\)/);
  assert.match(client, /case 'feature': ctx\.layout\.selectPanel\(featurePanelId\(destination\.id\) as MainPanelId\)/);
  assert.match(client, /key=\{selectedArea\?platformIdentityKey\(user\)\+'@'\+selectedArea:platformIdentityKey\(user\)\}/);
  assert.match(client, /initialArea=\{selectedArea\}/);
  assert.match(client, /key=\{landingArea\?platformIdentityKey\(user\)\+'@'\+landingArea:platformIdentityKey\(user\)\}/);
  assert.match(client, /initialArea=\{landingArea\}/);
  assert.match(client, /ctx\.sessions\.list\.subscribe/);
  assert.match(client, /ctx\.sessions\.list\.getSnapshot\(\)/);
  assert.match(client, /if \(!session \|\| session\.blank\) return \[\];/);
  assert.match(client, /session\.displayTitle \|\| session\.title \|\| '未命名会话'/);
  assert.match(client, /ctx\.uiWorkspace\.openSession\(id as Parameters<typeof ctx\.uiWorkspace\.openSession>\[0\]\)/);
});

test('feature pages keep the primary navigation and never invent operational data', async () => {
  const pages = await readFramework('FeaturePages.tsx');
  assert.match(pages, /<PlatformNavigation active=\{null\} onSelectCenter=\{onSelectCenter\} \/>/);
  assert.match(pages, /data-testid="metaontoos-feature-page"/);
  assert.match(pages, /export function featureIcon\(name: string, featureId: string\)/);
  assert.match(pages, /isFeatureGroupStart\(featureId\)/);
  assert.match(pages, /data-moo-feature-id=\{featureId\}/);
  assert.match(pages, /data-moo-feature-wide=\{size === 16 \? 'true' : 'false'\}/);
  assert.match(pages, /data-moo-feature-group-label=\{groupStart \? group\?\.label : undefined\}/);
  assert.doesNotMatch(pages, /FeatureGroupPage|FeatureGroupTrailing|FeatureOverviewPanel|data-feature-kind="overview"/, 'group headings are captions, not extra clickable pages');
  assert.match(pages, /copy\.state/);
  assert.match(pages, /copy\.actions\.map\(action => <PrimaryButton key=\{action\.label\} onClick=\{\(\) => onNavigate\(action\.destination\)\}/);
  assert.match(pages, /pending: boolean;/);
  assert.match(pages, /rows: readonly SessionRow\[\];/);
  assert.match(pages, /正在读取会话…/);
  assert.match(pages, /还没有会话/);
  assert.match(pages, /rows\.map\(row => \{/);
  assert.doesNotMatch(pages, /Math\.random|mock|placeholder.*(?:实例|指标|待办)/i, 'unwired features must not render made-up metrics or tasks');
  const data = await readFrontend('features/data/DataCenterPage.tsx');
  assert.match(data, /export type DataCenterArea=Work;/);
  assert.match(data, /const dataCenterAreas:readonly Work\[\]=\['catalog','access','objects','issues','operations','runs','mapping','service'\];/);
  assert.match(data, /initialArea\?:DataCenterArea/);
  assert.match(data, /const landingArea=initialArea&&dataCenterAreas\.includes\(initialArea\)\?initialArea:undefined;/);
  assert.match(data, /initialObject\?\{owner,id:'objects'\}:landingArea\?\{owner,id:landingArea\}:null/);
});

test('feature page styles stay scoped to MetaOntoOS tokens and support narrow layouts', async () => {
  const css = (await readFramework('feature-pages.css')).replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /!important/);
  assert.doesNotMatch(css, /--dsw-/);
  assert.doesNotMatch(css, /data-ds-(?!dark-theme)/);
  assert.doesNotMatch(css, /dsh-client|\.ds-/);
  assert.doesNotMatch(css, /^\s*(?:header|aside|button|nav|main|section|h1|h2|p|ul|li|small|strong|time)(?=[\s.{:#]|$)/m, 'no bare element selectors');
  assert.match(css, /\.moo-feature-glyph/);
  assert.match(css, /content: attr\(data-moo-feature-group-label\)/);
  assert.match(css, /data-moo-feature-wide="true"\]\[data-moo-feature-group-start\]/);
  assert.match(css, /\.moo-feature-badge/);
  assert.match(css, /background-color: #eef0ff/);
  assert.match(css, /> div:has\(> button\[aria-current="page"\] \[data-moo-feature-id\]\)/);
  assert.match(css, /:where\(nav:has\(\[data-moo-feature-id\]\)\) button\[aria-current="page"\] \{/);
  assert.match(css, /button\[aria-current="page"\] \[data-moo-feature-id\]/);
  assert.doesNotMatch(css, /moo-feature-group-tag|moo-feature-entry|moo-feature-grid|moo-feature-note/);
  assert.match(css, /\.moo-feature-button:focus-visible/);
  assert.match(css, /\.moo-feature-session-row:focus-visible/);
  assert.match(css, /var\(--moo-color-canvas/);
  assert.match(css, /@container \(max-width: 760px\)/);
  assert.match(css, /@container \(max-width: 520px\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});
