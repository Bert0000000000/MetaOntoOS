'use strict';

/**
 * MetaOntoOS 应用交付原型（2026-12-22 边界修订版）浏览器回归。
 *
 * 验证对象：独立、离线的单文件 HTML 原型，不是正式工作台或真实服务。
 * 核心边界：
 *   1. FDE 工作台只是应用交付目录：一个项目 -> 一个 DSH 原工作区 ID；
 *      不内嵌 DSH 会话栏、会话列表或第二个“新会话”入口。进入建设是显式交接。
 *   2. 交付候选只能在 FDE 验收，发布必须由人确认，发布前不进入应用中心。
 *   3. 应用中心只列已交付可运行版本；进入应用后为独立有界运行窗口（移动端占满视口），
 *      默认业务前台，可切换应用内“运行管理”；项目、会话、开发不在此出现。
 *   4. 离线数据仅存当前页面内存；不连接模型、数据库或真实 DSH。
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { launch } = require('./cdp-helper.cjs');

const ROOT = path.resolve(__dirname, '../../../..');
const SOURCE = path.join(ROOT, 'docs/prototypes/application-generation.src');
const OUTPUT = path.join(ROOT, 'docs/prototypes/application-generation-demo.html');
const REPORT_DIR = __dirname;
const SHOTS = path.join(REPORT_DIR, 'screenshots');
const OUTPUT_URL = pathToFileURL(OUTPUT).href;

let browser;
let resetSeq = 0;
const checks = [];
const screenshots = [];
const consoleErrors = [];
let buildHash = '';

const norm = (value) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const eq = (actual, expected, label) => {
  if (actual !== expected) throw new Error(`${label}：期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
};

async function text(selector) {
  const value = await browser.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el ? el.innerText : ''; })()`);
  return norm(value);
}
async function texts(selector) {
  return await browser.evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).map(el => String(el.innerText || '').replace(/\\s+/g, ' ').trim())`);
}
async function count(selector) { return await browser.evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`); }
async function exists(selector) { return (await count(selector)) > 0; }
async function value(selector) { return await browser.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el ? el.value : null; })()`); }
async function attr(selector, name) { return await browser.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el ? el.getAttribute(${JSON.stringify(name)}) : null; })()`); }
async function activeId() { return await browser.evaluate(`document.activeElement ? document.activeElement.id : ''`); }
async function rect(selector) {
  return await browser.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; })()`);
}
async function click(selector, waitMs = 180) { await browser.click(selector); await browser.wait(waitMs); }
async function setValue(selector, val) { await browser.setValue(selector, val); await browser.wait(160); }

async function reset(width = 1440, height = 1000) {
  resetSeq += 1;
  await browser.setViewport(width, height);
  await browser.navigate(`${OUTPUT_URL}?qa=${resetSeq}&t=${Date.now()}`);
  await browser.wait(180);
}

async function settle() {
  await browser.evaluate(`(async () => {
    const animations = document.getAnimations().filter(a => a.playState === 'running');
    if (!animations.length) return;
    await Promise.race([
      Promise.all(animations.map(a => a.finished.catch(() => null))),
      new Promise(resolve => setTimeout(resolve, 850))
    ]);
  })()`);
  await browser.wait(70);
}

async function snap(file) {
  await settle();
  await browser.screenshot(path.join(SHOTS, file));
  screenshots.push(`screenshots/${file}`);
}

async function assertNoHorizontalOverflow(label, selectors = []) {
  const result = await browser.evaluate(`(() => {
    const vw = window.innerWidth;
    const ignored = (el) => {
      let p = el.parentElement;
      while (p) {
        const cs = getComputedStyle(p);
        if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll' || cs.overflowX === 'hidden') && p.scrollWidth > p.clientWidth + 1) return true;
        if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && p.getBoundingClientRect().right <= vw + 1) return true;
        p = p.parentElement;
      }
      return false;
    };
    const bad = Array.from(document.querySelectorAll('#app *')).filter(el => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (cs.display === 'none' || cs.visibility === 'hidden' || r.width <= 0 || r.height <= 0) return false;
      if (cs.position === 'fixed' || el.closest('svg') || el.closest('dialog:not([open])')) return false;
      if (ignored(el)) return false;
      return r.right > vw + 1 || r.left < -1;
    }).slice(0, 8).map(el => ({ tag: el.tagName, id: el.id, cls: String(el.className).slice(0, 80), left: Math.round(el.getBoundingClientRect().left), right: Math.round(el.getBoundingClientRect().right) }));
    const boxes = {};
    for (const selector of ${JSON.stringify(selectors)}) {
      boxes[selector] = Array.from(document.querySelectorAll(selector)).map(el => {
        const r = el.getBoundingClientRect();
        return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width) };
      });
    }
    return { vw, docScroll: document.documentElement.scrollWidth, bodyScroll: document.body.scrollWidth, bad, boxes };
  })()`);
  eq(result.docScroll, result.vw, `${label}：document 横向滚动宽度`);
  eq(result.bodyScroll, result.vw, `${label}：body 横向滚动宽度`);
  assert(result.bad.length === 0, `${label}：发现元素越出视口 ${JSON.stringify(result.bad)}`);
  return result;
}

async function visibleUnnamedControls() {
  return await browser.evaluate(`Array.from(document.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea')).filter(el => {
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    if (cs.display === 'none' || cs.visibility === 'hidden' || r.width <= 0 || r.height <= 0) return false;
    return !(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || String(el.innerText || '').replace(/\\s+/g, ' ').trim() || el.getAttribute('title') || el.getAttribute('placeholder'));
  }).map(el => el.id || el.tagName)`);
}

async function check(id, title, fn) {
  resetSeq += 1;
  const startConsole = browser.consoleMessages.length;
  const startErrors = browser.pageErrors.length;
  try {
    await fn();
    const errors = browser.pageErrors.slice(startErrors);
    const consoleProblems = browser.consoleMessages.slice(startConsole).filter(m => m.type === 'error');
    if (errors.length || consoleProblems.length) throw new Error(`运行期异常：${JSON.stringify({ errors, consoleProblems })}`);
    checks.push({ id, title, status: 'passed' });
    console.log(`PASS ${String(id).padStart(2, '0')} ${title}`);
  } catch (error) {
    checks.push({ id, title, status: 'failed', error: error.message });
    console.log(`FAIL ${String(id).padStart(2, '0')} ${title}\n     ${error.message}`);
  }
}

function sha256(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }

async function openInspectionRuntime() {
  await reset();
  await click('#proto-tab-center');
  await click('#app-open-inspection');
  assert(await exists('.runtime-screen[data-runtime-app="inspection"]'), '未进入设备巡检助手运行态');
}

async function main() {
  fs.rmSync(SHOTS, { recursive: true, force: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  browser = await launch({ width: 1440, height: 1000 });
  buildHash = sha256(OUTPUT);
  const sourceHash = (name) => sha256(path.join(SOURCE, name));

  await check(1, '构建产物自包含、离线、无宿主写入，并同步包含有界覆盖层样式', async () => {
    const html = fs.readFileSync(OUTPUT, 'utf8');
    assert(html.length > 220000, `产物过小：${html.length}`);
    assert(html.includes('<style') && html.includes('<script'), '缺少内联样式或脚本');
    assert(!/<script[^>]+src=/i.test(html), '不应引用外部脚本');
    assert(!/<link[^>]+href=["']https?:/i.test(html), '不应引用外部样式');
    assert(!/\bfetch\s*\(|XMLHttpRequest|new\s+WebSocket|localStorage|sessionStorage/.test(html), '不应含真实网络或浏览器持久化调用');
    assert(!/window\.__DSH\b|window\.parent\b|window\.top\b|parent\.postMessage\b|top\.postMessage\b|document\.cookie\b|indexedDB\b/.test(html), '不应读写 DSH 宿主全局、Cookie、iframe 父窗口或浏览器持久化状态');
    assert(html.includes('应用 Agent') && html.includes('不复制 DSH 会话框架'), '产物不是本轮边界修订版本');
    assert(html.includes('.boundary-pair') && /@media\s*\(max-width:\s*720px\)/.test(html) && /@media\s*\(max-width:\s*520px\)/.test(html), '产物缺少响应式规则');
    for (const file of ['app.js', 'styles.css', 'template.html', 'build.cjs']) assert(fs.statSync(path.join(SOURCE, file)).size > 0, `缺少源文件 ${file}`);
    assert(fs.statSync(path.join(SOURCE, 'app.js')).mtimeMs > 0 && buildHash, '无法读取产物哈希');
  });

  await check(2, 'FDE 工作台是有界交付目录：六项目、六个唯一 DSH 工作区、无嵌套会话框架', async () => {
    await reset();
    eq(await count('.proto-window'), 1, '有界工作台窗口数');
    eq(await attr('.proto-window', 'data-module'), 'fde', '当前模块');
    eq(await count('.platform-topbar'), 0, '不应渲染旧平台顶栏');
    eq(await count('.dsh-workspace, .dsh-side, .dsh-main, .dsh-context'), 0, '不应内嵌 DSH 框架');
    eq(await count('#btn-new-session, [data-action="new-session"], .session-item, .dsh-composer'), 0, '不应出现嵌套新会话或会话列表');
    eq(await count('.project-card'), 6, 'FDE 初始项目数');
    const cardData = await browser.evaluate(`Array.from(document.querySelectorAll('.project-card')).map(el => ({ id: el.dataset.projectCard, workspace: (el.querySelector('.project-ws .mono') || {}).textContent || '', buttons: Array.from(el.querySelectorAll('button')).map(b => b.innerText.replace(/\\s+/g,' ').trim()) }))`);
    const workspaces = cardData.map(x => x.workspace);
    eq(new Set(workspaces).size, 6, '项目绑定的唯一工作区数量');
    assert(cardData.every(x => /^dsh-ws-[a-z0-9]+$/.test(x.workspace)), '存在非法工作区 ID');
    assert(cardData.every(x => x.buttons.some(b => b.includes('在 DSH 中'))), '每个项目应仅通过显式交接进入 DSH');
    assert(cardData.every(x => !x.buttons.some(b => b.includes('新会话'))), '项目卡不应提供新会话按钮');
    const buttonLabels = await texts('button');
    assert(!buttonLabels.some(x => x === '新会话'), '页面按钮中不应出现“新会话”');
    const page = await browser.evaluate(`document.body.innerText.replace(/\\s+/g, ' ').trim()`);
    assert(page.includes('会话与产物由 DSH 托管') && page.includes('不复制 DSH 会话框架'), 'FDE 边界说明缺失');
    const r = await rect('.proto-window');
    assert(r.left >= 40 && r.right <= 1400 && r.top >= 20 && r.bottom <= 980, `有界窗口应留在桌面舞台内：${JSON.stringify(r)}`);
    await assertNoHorizontalOverflow('FDE 桌面');
    await snap('01-fde-projects-desktop.png');
  });

  await check(3, 'FDE 项目状态筛选、关键词搜索、空态与清除筛选', async () => {
    await reset();
    await click('#project-filter-acceptance');
    eq(await count('.project-card'), 2, '待验收项目数');
    const names = (await texts('.project-title')).join('|');
    assert(names.includes('巡检异常上报与复核') && names.includes('供应商准入 · 首版交付'), '待验收项目筛选不正确');
    eq(await attr('#project-filter-acceptance', 'aria-pressed'), 'true', '待验收筛选状态');
    await snap('02-fde-filter-acceptance-desktop.png');
    await setValue('#project-search', '供应商');
    eq(await count('.project-card'), 1, '筛选与搜索组合结果');
    assert((await text('.project-title')).includes('供应商准入'), '搜索未保留正确项目');
    await setValue('#project-search', '没有这个项目xyz');
    eq(await count('.project-card'), 0, '空搜索结果');
    assert((await text('.empty-state')).includes('没有找到匹配的项目'), '项目空态文案缺失');
    await click('[data-action="reset-project-filters"]');
    eq(await count('.project-card'), 6, '清除筛选后项目数');
    eq(await value('#project-search'), '', '清除筛选后搜索词');
  });

  await check(4, 'DSH 交接须显式确认：弹窗带工作区与上下文，确认只交接不跳转、不创建会话', async () => {
    await reset();
    await click('#dsh-open-inspection');
    eq(await browser.evaluate(`document.getElementById('modal-dialog').open`), true, '打开 DSH 交接弹窗');
    assert((await text('#modal-title')).includes('在 DSH 中打开项目工作区'), '交接弹窗标题不正确');
    const modal = await text('.modal-card');
    assert(modal.includes('dsh-ws-7c41') && modal.includes('唯一绑定工作区') && modal.includes('不启动真实 DSH') && modal.includes('不调用模型'), '交接弹窗缺少工作区或边界说明');
    assert(modal.includes('交接给建设 Agent 的上下文'), '交接上下文区域缺失');
    eq(await activeId(), 'btn-dsh-open-handoff', '交接弹窗初始焦点');
    eq(await count('.dsh-workspace'), 0, '打开交接弹窗前不应已内嵌 DSH');
    await snap('03-dsh-handoff-modal-desktop.png');
    await click('#btn-dsh-open-handoff');
    eq(await browser.evaluate(`document.getElementById('modal-dialog').open`), false, '确认交接后弹窗关闭');
    assert(await exists('.fde-page'), '确认交接后仍停留 FDE 目录');
    eq(await count('.dsh-workspace, #btn-new-session, .dsh-side'), 0, '确认交接后仍不复制 DSH 框架');
    assert((await text('#toast-root')).includes('已交接 DSH 工作区 dsh-ws-7c41'), '确认交接提示不正确');
    eq(await activeId(), 'dsh-open-inspection', '关闭交接弹窗后的焦点归还');
  });

  await check(5, '新建交付项目校验、唯一工作区分配、未交付前不进入应用中心', async () => {
    await reset();
    await click('#btn-new-project');
    assert((await text('#modal-title')).includes('新建交付项目'), '新建弹窗应使用交付项目语义');
    assert((await text('.modal-card')).includes('DSH 工作区') && !(await browser.evaluate(`document.querySelector('.modal-card').innerText.includes('新会话')`)), '新建弹窗不应承诺复制会话');
    await snap('04-new-project-modal-desktop.png');
    await click('#new-project-form button[type="submit"]');
    assert((await text('#project-name-error')).includes('请填写项目名称'), '空名称未校验');
    await setValue('#new-project-name', '巡检异常上报与复核');
    await click('#new-project-form button[type="submit"]');
    assert((await text('#project-name-error')).includes('已有同名项目'), '重名项目未校验');
    await setValue('#new-project-name', '仓储盘点差异追溯');
    await setValue('#new-project-domain', '仓储物流');
    await setValue('#new-project-target', '__new__');
    await setValue('#new-project-requirement', '扫码记录盘点差异，库管组长复核后调整并保留回执。');
    await click('#new-project-form button[type="submit"]');
    eq(await browser.evaluate(`document.getElementById('modal-dialog').open`), true, '创建后应打开交接弹窗');
    assert((await text('#modal-title')).includes('在 DSH 中打开项目工作区'), '创建后应停在交接环节');
    eq(await count('.project-card'), 7, '新建后项目数');
    const first = await browser.evaluate(`(() => { const c = document.querySelector('.project-card'); return { text: c.innerText.replace(/\\s+/g,' ').trim(), workspace: c.querySelector('.project-ws .mono').textContent.trim(), buttons: Array.from(c.querySelectorAll('button')).map(b => b.innerText.replace(/\\s+/g,' ').trim()) }; })()`);
    assert(first.text.includes('仓储盘点差异追溯') && first.text.includes('仓储物流') && first.text.includes('方案中'), '新项目卡内容不正确');
    assert(first.buttons.some(b => b.includes('在 DSH 中开始建设')) && !first.buttons.some(b => b.includes('验收候选') || b.includes('运行应用')), '新项目不应直接出现候选或运行入口');
    const otherWorkspaces = await browser.evaluate(`Array.from(document.querySelectorAll('.project-card .project-ws .mono')).slice(1).map(x => x.textContent.trim())`);
    assert(!otherWorkspaces.includes(first.workspace), '新项目复用了已有工作区');
    assert((await text('.modal-card')).includes(first.workspace), '交接弹窗未使用新项目唯一工作区');
    assert((await text('#proto-tab-center')).includes('4'), '未发布项目不应增加应用中心数量');
    assert(await exists('.fde-page'), '新建后仍留在 FDE 目录');
    assert(!(await browser.evaluate(`document.body.innerText.includes('离线发送') || document.body.innerText.includes('继续讨论需求')`)), '不应出现旧工作区输入区');
    await click('#modal-dialog [data-action="close-modal"]');
    await snap('05-fde-created-project-desktop.png');
  });

  await check(6, '应用中心只展示四个已交付可运行版本，筛选与搜索真实联动', async () => {
    await reset();
    await click('#proto-tab-center');
    eq(await attr('.proto-window', 'data-module'), 'center', '当前模块');
    eq(await count('.app-card'), 4, '初始可运行应用数');
    const names = await texts('.app-title');
    assert(names.join('|') === '设备巡检助手|质量异常闭环|EHS 隐患上报|新员工入职办理', `应用卡顺序/内容不正确：${names.join('|')}`);
    const cards = await texts('.app-card');
    assert(cards.every(x => x.includes('进入应用')), '每张应用卡应有进入应用入口');
    const page = await text('#main-content');
    assert(page.includes('这里只展示可运行的已交付版本') && page.includes('运行管理'), '应用中心缺少边界说明');
    assert(!page.includes('巡检异常上报与复核') && !page.includes('供应商准入 · 首版交付') && !page.includes('仓储盘点差异追溯'), '未交付项目出现在应用中心');
    assert(!page.includes('新会话') && !page.includes('进入工作区') && !page.includes('打开工作区'), '应用中心不应出现 DSH 会话或开发入口');
    eq(await count('.dsh-workspace, #btn-new-session, .project-card'), 0, '应用中心不应含工作区/项目卡');
    await assertNoHorizontalOverflow('应用中心桌面');
    await snap('06-application-center-desktop.png');
    await click('#app-filter-pilot');
    eq(await count('.app-card'), 2, '试运行筛选数量');
    assert((await texts('.app-title')).join('|') === '质量异常闭环|新员工入职办理', '试运行结果不正确');
    eq(await attr('#app-filter-pilot', 'aria-pressed'), 'true', '试运行筛选状态');
    assert((await text('#main-content')).includes('找到 2 个可运行应用'), '筛选结果计数不正确');
    await setValue('#app-search', '质量管理');
    eq(await count('.app-card'), 1, '筛选与业务域搜索叠加结果');
    assert((await text('.app-title')).includes('质量异常闭环'), '搜索业务域命中错误');
    await setValue('#app-search', '完全不存在xyz');
    eq(await count('.app-card'), 0, '应用空态数量');
    assert((await text('.empty-state')).includes('没有找到匹配的应用'), '应用空态缺失');
    await snap('07-application-center-empty.png');
    await click('[data-action="reset-app-filters"]');
    eq(await count('.app-card'), 4, '清除应用筛选后数量');
    eq(await value('#app-search'), '', '清除后搜索框');
  });

  await check(7, '进入应用为独立有界运行窗口：默认业务前台，不出现 FDE、DSH 或全局导航；退出保留筛选', async () => {
    await reset();
    await click('#proto-tab-center');
    await click('#app-filter-pilot');
    await click('#app-open-quality');
    eq(await count('.proto-header, .fde-page, .dsh-workspace, #btn-new-session'), 0, '应用运行态不应出现交付/会话框架');
    assert(await exists('.runtime-screen[data-runtime-app="quality"]'), '未进入质量应用');
    eq(await attr('#mode-business', 'aria-pressed'), 'true', '进入默认视图应为业务工作台');
    eq(await attr('#mode-admin', 'aria-pressed'), 'false', '运行管理不应默认激活');
    const runtimeText = await text('.runtime-screen');
    assert(runtimeText.includes('质量异常闭环') && runtimeText.includes('业务工作台') && runtimeText.includes('运行管理') && runtimeText.includes('返回应用中心'), '运行态顶栏内容不完整');
    assert(runtimeText.includes('返回应用中心'), '缺少退出入口');
    assert(!runtimeText.includes('新会话') && (await count('.runtime-screen .global-nav, .runtime-screen .fde-page, .runtime-screen .dsh-workspace, .runtime-screen #btn-new-session, .runtime-screen [data-action="new-project"]')) === 0, '运行态混入开发框架或新建会话入口');
    const stage = await browser.evaluate(`(() => { const a = document.querySelector('.proto-stage-runtime .app-window').getBoundingClientRect(); const b = document.querySelector('.runtime-screen').getBoundingClientRect(); return { aw: a.width, ah: a.height, sw: b.width, sh: b.height, vw: innerWidth, vh: innerHeight }; })()`);
    assert(stage.sw <= stage.vw && stage.sh <= stage.vh && Math.abs(stage.sw - (stage.aw - 2)) < 1 && Math.abs(stage.sh - (stage.ah - 2)) < 1, `独立运行窗口应完整承载运行容器：${JSON.stringify(stage)}`);
    await assertNoHorizontalOverflow('应用运行桌面');
    await clipSafe(stage);
    // 质量应用的试运行横幅 + 运行管理按钮均在首屏顶栏可见
    const mb = await rect('#mode-business'), ma = await rect('#mode-admin'), ex = await rect('#btn-exit-runtime');
    assert(mb.top >= 0 && mb.bottom <= stage.vh && ma.top >= 0 && ma.bottom <= stage.vh && ex.left >= 0 && ex.right <= stage.vw, '运行态关键导航不在视口内');
    await snap('08-runtime-business-desktop.png');
    await click('#btn-exit-runtime');
    assert(await exists('.proto-window[data-module="center"]'), '退出应用后应回应用中心');
    eq(await attr('#app-filter-pilot', 'aria-pressed'), 'true', '退出后应保留试运行筛选');
    eq(await count('.app-card'), 2, '退出后筛选结果数量');
    const active = await activeId();
    assert(/^app-open-/.test(active), `退出后焦点应回原应用入口，实际 ${active}`);
  });

  await check(8, '候选验收独立于应用中心：可试办、不改变应用中心，退出返还焦点', async () => {
    await reset();
    await click('#candidate-preview-btn-supplier');
    await settle();
    assert(await exists('.preview-window'), '未打开候选验收容器');
    eq(await count('.proto-window[data-module], .dsh-workspace, #btn-new-session'), 0, '候选验收不应含模块壳或会话框架');
    assert(await exists('.preview-window .runtime-screen'), '候选验收缺少运行预览');
    const previewText = await text('.preview-window');
    assert(previewText.includes('候选 v0.5.0') && previewText.includes('尚未进入应用中心') && previewText.includes('供应商准入'), '候选验收头部或边界文案不正确');
    assert(previewText.includes('应用内 Agent') && previewText.includes('发布后启用'), '候选应展示内嵌 Agent 预告');
    await assertNoHorizontalOverflow('候选验收桌面');
    await snap('09-candidate-preview-desktop.png');
    const before = await browser.evaluate(`document.querySelector('.preview-window').innerText.replace(/\\s+/g,' ').trim()`);
    await click('#btn-preview-business-action');
    const after = await browser.evaluate(`document.querySelector('.preview-window').innerText.replace(/\\s+/g,' ').trim()`);
    assert(after !== before && (await text('#toast-root')).includes('未进入应用中心'), '候选内试办应与当前预览联动且不发布');
    await click('#btn-exit-preview');
    assert(await exists('.fde-page'), '退出候选验收应回 FDE 工作台');
    eq(await count('.app-card'), 0, '退出后不应跳到应用中心');
    eq(await count('.project-card'), 6, '退出后 FDE 项目应完整');
    eq(await activeId(), 'candidate-preview-btn-supplier', '候选验收退出后的焦点');
  });

  await check(9, '候选发布必须人工确认与命名校验；新应用以试运行进入中心', async () => {
    await reset();
    await click('#candidate-preview-btn-supplier');
    await click('#btn-confirm-publish');
    assert(await browser.evaluate(`document.getElementById('modal-dialog').open`), '发布确认弹窗未打开');
    const modal = await text('.modal-card');
    assert(modal.includes('发布到应用中心') && modal.includes('P-2026-012') && modal.includes('dsh-ws-5a10') && modal.includes('v0.5.0') && modal.includes('试运行'), '发布确认不透明：缺少来源、版本或目标状态');
    await snap('10-publish-confirm-modal-desktop.png');
    await setValue('#publish-app-name', 'x');
    await click('#confirm-publish-candidate');
    assert((await text('#publish-app-error')).includes('应用名称至少需要 2 个字符'), '发布名称下限未校验');
    await setValue('#publish-app-name', '设备巡检助手');
    await click('#confirm-publish-candidate');
    assert((await text('#publish-app-error')).includes('已有同名应用'), '发布重名未校验');
    await setValue('#publish-app-name', '仓储盘点差异助手');
    await click('#confirm-publish-candidate');
    eq(await browser.evaluate(`document.getElementById('modal-dialog').open`), false, '发布后弹窗应关闭');
    assert(await exists('.proto-window[data-module="center"]'), '发布后应进入应用中心');
    eq(await count('.app-card'), 5, '发布后应用数');
    eq(await count('[data-app-card="app-supplier"]'), 1, '新应用卡缺失');
    const card = await text('[data-app-card="app-supplier"]');
    assert(card.includes('仓储盘点差异助手') && card.includes('试运行') && card.includes('v0.5.0') && card.includes('进入应用'), '新应用卡状态或版本不正确');
    assert((await text('#proto-tab-center')).includes('5'), '模块页签计数未更新');
    assert((await text('#toast-root')).includes('已发布 仓储盘点差异助手 v0.5.0'), '发布回执提示不正确');
    await assertNoHorizontalOverflow('发布后应用中心桌面');
    await snap('11-application-center-published-desktop.png');
    await click('#app-open-app-supplier');
    assert(await exists('.runtime-screen[data-runtime-app="app-supplier"]'), '新应用可进入运行态');
    assert((await text('.runtime-screen')).includes('仓储盘点差异助手') && (await text('.runtime-screen')).includes('试运行'), '新运行态标题或环境标记错误');
  });

  await check(10, '已有应用的候选升级需要确认，名称只读，发布后中心版本更新', async () => {
    await reset();
    await click('#candidate-preview-btn-inspection');
    const preview = await text('.preview-window');
    assert(preview.includes('候选 v1.4.0') && preview.includes('尚未进入应用中心'), '未显示巡检候选 v1.4.0');
    await click('#btn-confirm-publish');
    assert(await browser.evaluate(`document.getElementById('modal-dialog').open`), '更新确认弹窗未打开');
    const modal = await text('.modal-card');
    assert(modal.includes('更新应用中心版本') && modal.includes('v1.4.0') && modal.includes('不会直接替换线上版本'), '已有应用升级确认说明不完整');
    eq(await value('#publish-app-name'), '设备巡检助手', '升级时应用名应沿用');
    eq(await browser.evaluate(`document.getElementById('publish-app-name').readOnly`), true, '升级时名称应只读');
    await snap('12-update-confirm-modal-desktop.png');
    await click('#confirm-publish-candidate');
    assert(await exists('.proto-window[data-module="center"]'), '更新后应回应用中心');
    eq(await count('.app-card'), 4, '升级不应新增应用数');
    const card = await text('[data-app-card="inspection"]');
    assert(card.includes('v1.4.0') && card.includes('试运行'), `升级后应体现 v1.4.0 试运行：${card}`);
    assert((await text('#toast-root')).includes('已更新 设备巡检助手 v1.4.0'), '升级回执提示不正确');
  });

  await check(11, '应用内运行管理可达全部五个页签，且运行态回项目仍走显式 DSH 交接', async () => {
    await openInspectionRuntime();
    const businessHome = await text('.runtime-screen');
    assert(businessHome.includes('今日待巡检') && businessHome.includes('向应用 Agent 提问'), '业务前台缺少指标或应用 Agent 入口');
    await click('#mode-admin');
    assert(await exists('.runtime-page'), '未进入运行管理页');
    assert((await text('#runtime-main')).includes('运行管理') && (await text('#runtime-main')).includes('服务与运行概览'), '运行管理标题或概览缺失');
    eq(await attr('#mode-admin', 'aria-pressed'), 'true', '运行管理视图状态');
    eq(await count('.fde-page, .dsh-workspace, #btn-new-session'), 0, '运行管理不应变成建设工作区');
    await assertNoHorizontalOverflow('运行管理桌面');
    await snap('13-runtime-admin-overview-desktop.png');
    const tabs = [['members', '已授权成员', '14-runtime-admin-members-desktop.png'], ['agent', '应用 Agent', '15-runtime-admin-agent-desktop.png'], ['data', '运行数据', '16-runtime-admin-data-desktop.png'], ['audit', '审计记录', '17-runtime-admin-audit-desktop.png']];
    for (const [key, label, shot] of tabs) {
      await click(`#admin-tab-${key}`);
      eq(await attr(`#admin-tab-${key}`, 'aria-pressed'), 'true', `${label} 页签状态`);
      assert((await text('#runtime-main')).includes(label), `未显示 ${label} 内容`);
      await snap(shot);
    }
    const adminText = await text('#runtime-main');
    assert(adminText.includes('审计记录') && adminText.includes('6 条记录'), '初始运行期审计不完整');
    const tabsBox = await browser.evaluate(`Array.from(document.querySelectorAll('.admin-nav button')).map(el => { const r = el.getBoundingClientRect(); return { id: el.id, left: r.left, right: r.right, w: r.width }; })`);
    assert(tabsBox.length === 5 && tabsBox.every(x => x.w > 0), '管理页签数量或可见性不正确');
    // 页面内返回建设项目也必须是交接确认，而不是内嵌会话。
    await click('#btn-runtime-dsh');
    assert(await browser.evaluate(`document.getElementById('modal-dialog').open`), '运行态返回建设项目未打开交接弹窗');
    assert((await text('#modal-title')).includes('在 DSH 中打开项目工作区'), '运行态交接弹窗标题不正确');
    await click('#modal-dialog [data-action="close-modal"]');
    assert(await exists('.runtime-screen[data-runtime-app="inspection"]'), '取消交接应留在当前应用运行态');
    await click('#mode-business');
    eq(await attr('#mode-business', 'aria-pressed'), 'true', '可返回业务工作台');
  });

  await check(12, '暂停/恢复对外服务须显式确认、阻断业务动作并写入审计', async () => {
    await openInspectionRuntime();
    await click('#mode-admin');
    await click('#btn-service-toggle');
    assert(await browser.evaluate(`document.getElementById('modal-dialog').open`), '暂停确认弹窗未打开');
    assert((await text('.modal-card')).includes('暂停对外服务') && (await text('.modal-card')).includes('离线原型'), '暂停弹窗缺少影响范围或边界说明');
    await snap('18-pause-confirm-modal-desktop.png');
    await click('#modal-dialog [data-action="close-modal"]');
    assert((await text('.runtime-screen')).includes('服务运行中'), '取消暂停不应改变运行状态');
    await click('#btn-service-toggle');
    await click('#confirm-service-toggle');
    assert((await text('.runtime-screen')).includes('服务已暂停'), '确认后状态未变为已暂停');
    assert((await text('#btn-service-toggle')).includes('恢复对外服务'), '暂停后按钮未切换恢复');
    assert((await text('#toast-root')).includes('对外服务已暂停'), '暂停后缺少反馈');
    await snap('19-runtime-admin-paused-desktop.png');
    await click('#mode-business');
    const business = await text('.runtime-screen');
    assert(business.includes('对外服务已暂停') && business.includes('新的业务提交已停用'), '暂停后业务前台缺少阻断提示');
    eq(await browser.evaluate(`document.querySelector('[data-action="demo-business-action"]').disabled`), true, '暂停后主业务按钮应禁用');
    await snap('20-runtime-business-paused-desktop.png');
    await click('#mode-admin');
    await click('#btn-service-toggle');
    assert((await text('#confirm-service-toggle')).includes('确认恢复'), '恢复按钮文案不正确');
    await click('#confirm-service-toggle');
    assert((await text('.runtime-screen')).includes('服务运行中'), '恢复后状态未回到运行中');
    assert((await text('#btn-service-toggle')).includes('暂停对外服务'), '恢复后按钮未恢复暂停动作');
    await click('#admin-tab-audit');
    const audit = await text('#runtime-main');
    assert(audit.includes('8 条记录') && audit.includes('恢复对外服务') && audit.includes('暂停对外服务'), '暂停/恢复审计未追加两条可核对记录');
    await snap('21-runtime-admin-audit-after-control-desktop.png');
  });

  await check(13, '应用内 Agent 隔离在运行态：覆盖层不出运行窗口，先草稿、取消不留痕、确认才回执', async () => {
    await openInspectionRuntime();
    await click('#btn-open-agent-inspection');
    assert(await exists('#agent-panel'), '应用 Agent 抽屉未打开');
    const layer = await browser.evaluate(`(() => {
      const box = (selector) => { const r = document.querySelector(selector).getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
      const overlay = document.querySelector('.agent-overlay'); const screen = document.querySelector('.runtime-screen'); const win = document.querySelector('.app-window');
      const cs = getComputedStyle(overlay); return { position: cs.position, overflow: cs.overflow, window: box('.app-window'), screen: box('.runtime-screen'), overlay: box('.agent-overlay'), scrim: box('.agent-scrim'), drawer: box('.agent-drawer'), screenRadius: getComputedStyle(screen).borderRadius, windowRadius: getComputedStyle(win).borderRadius };
    })()`);
    eq(layer.position, 'absolute', '应用 Agent 覆盖层应相对运行窗口定位');
    eq(layer.overflow, 'hidden', '应用 Agent 覆盖层应裁切在运行窗口圆角内');
    eq(layer.screenRadius, layer.windowRadius, '运行屏幕应继承有界窗口圆角');
    for (const [label, b] of [['overlay', layer.overlay], ['scrim', layer.scrim], ['drawer', layer.drawer]]) {
      assert(b.left >= layer.window.left - 0.5 && b.top >= layer.window.top - 0.5 && b.right <= layer.window.right + 0.5 && b.bottom <= layer.window.bottom + 0.5, `应用 Agent ${label} 越出有界应用窗口：${JSON.stringify({ layer: b, window: layer.window })}`);
    }
    assert(Math.abs(layer.overlay.left - layer.screen.left) <= 1 && Math.abs(layer.overlay.right - layer.screen.right) <= 1 && Math.abs(layer.overlay.top - layer.screen.top) <= 1 && Math.abs(layer.overlay.bottom - layer.screen.bottom) <= 1, '应用 Agent 遮罩应只覆盖运行屏幕，不应固定铺满整个浏览器视口');
    const panel0 = await text('#agent-panel');
    assert(panel0.includes('应用内 Agent · 仅当前应用') && panel0.includes('不调用真实模型'), 'Agent 抽屉身份或边界说明缺失');
    assert(panel0.includes('今天有哪些待办') && panel0.includes('帮我整理办理草稿'), '建议问题缺失');
    await snap('22-runtime-agent-drawer-desktop.png');
    await setValue('#agent-input', '请帮我登记一条设备巡检异常记录。');
    await click('[data-action="send-agent"]', 260);
    assert(await exists('.agent-draft'), 'Agent 未先产生待确认草稿');
    let panel = await text('#agent-panel');
    assert(panel.includes('待确认草稿') && panel.includes('尚未提交') && panel.includes('取消草稿') && panel.includes('确认提交'), '草稿缺少确认/取消动作或状态');
    await snap('23-runtime-agent-draft-desktop.png');
    await click('[data-action="cancel-agent-draft"]', 200);
    assert(!(await exists('.agent-draft')), '取消后不应保留草稿');
    panel = await text('#agent-panel');
    assert(panel.includes('已取消这份草稿') && !panel.includes('演示回执 D-'), '取消草稿不应生成回执');
    await setValue('#agent-input', '帮我登记一条事项');
    await click('[data-action="send-agent"]', 260);
    assert(await exists('.agent-draft'), '第二次提交未生成草稿');
    await click('[data-action="confirm-agent-draft"]', 260);
    assert(!(await exists('.agent-draft')), '确认后草稿应转为记录');
    panel = await text('#agent-panel');
    assert(/演示回执 D-[A-Z0-9]+/.test(panel) && panel.includes('仅保留在当前页面'), '确认后缺少演示回执或边界说明');
    assert((await text('#toast-root')).includes('演示回执'), '确认提交后缺少反馈');
    const toastLayer = await browser.evaluate(`(() => { const box = (selector) => { const r = document.querySelector(selector).getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }; return { shown: document.querySelector('#toast-root').classList.contains('show'), toast: box('#toast-root'), window: box('.app-window') }; })()`);
    assert(toastLayer.shown, '确认提交后 toast 应处于显示态');
    assert(toastLayer.toast.top >= toastLayer.window.top + 8 && toastLayer.toast.bottom <= toastLayer.window.bottom - 8 && toastLayer.toast.left >= toastLayer.window.left && toastLayer.toast.right <= toastLayer.window.right, `桌面 toast 应留在有界应用窗口内：${JSON.stringify(toastLayer)}`);
    await snap('24-runtime-agent-receipt-desktop.png');
    await click('[data-action="close-agent"]');
    eq(await count('#agent-panel'), 0, '关闭 Agent 后抽屉应消失');
    assert(await exists('.runtime-screen[data-runtime-app="inspection"]'), '关闭 Agent 后应仍在运行应用');
    const businessAfterAgent = await text('.runtime-screen');
    assert(businessAfterAgent.includes('Agent 草稿') && businessAfterAgent.includes('已提交'), '确认后的演示记录未反映到当前应用业务页');
    eq(await count('.fde-page, .dsh-workspace, .dsh-side'), 0, '运行 Agent 不应打开建设会话框架');
  });

  await check(14, '应用 Agent 配置校验、保存生效且只影响当前应用', async () => {
    await openInspectionRuntime();
    await click('#mode-admin');
    await click('#admin-tab-agent');
    assert(await exists('#agent-config-form'), '应用 Agent 配置表单缺失');
    const section = await text('.runtime-page');
    assert(section.includes('应用 Agent') && section.includes('不是项目建设工作区里的 DSH Agent') && section.includes('只作用于「设备巡检助手」'), '配置页职责边界说明缺失');
    const original = await value('#agent-name');
    assert(original && original.length >= 2, '缺少初始 Agent 名称');
    await assertNoHorizontalOverflow('应用 Agent 配置桌面');
    await snap('25-runtime-admin-agent-desktop.png');
    await setValue('#agent-name', 'X');
    await click('#btn-save-agent-config');
    assert((await text('#agent-config-error')).includes('2–30 个字符'), 'Agent 名称长度未校验');
    assert((await browser.evaluate(`document.querySelector('.runtime-page').innerText.includes('修订 r1')`)), '校验失败不应更新修订号');
    await setValue('#agent-name', '巡检配置助手');
    await setValue('#agent-model', 'deepseek-pro');
    await setValue('#agent-greeting', '你好，我是巡检配置助手，仅处理设备巡检范围。');
    await setValue('#agent-prompt', '仅依据当前生效版本和当前岗位可见范围回答，不绕过角色权限，不在本人确认前提交或写入。');
    await click('#btn-save-agent-config');
    const configText = await text('.runtime-page');
    assert(configText.includes('修订 r2') && /已保存|已生效/.test(await text('#toast-root')), '合法保存未更新修订 r2 或缺少反馈');
    eq(await value('#agent-name'), '巡检配置助手', '保存后名称应保留');
    eq(await value('#agent-model'), 'deepseek-pro', '保存后模型应保留');
    await snap('26-runtime-agent-config-saved.png');
    await click('#btn-exit-runtime');
    await click('#app-open-quality');
    await click('#mode-admin');
    await click('#admin-tab-agent');
    assert((await value('#agent-name')) !== '巡检配置助手', '另一个应用不应继承巡检应用的 Agent 名称');
    assert((await value('#agent-model')) === 'deepseek-flash', '另一个应用不应继承巡检应用的模型配置');
    assert((await text('.runtime-page')).includes('修订 r1'), '另一个应用的修订号不应被修改');
  });

  await check(15, '桌面原型无未命名控件，弹窗焦点可预测，重置恢复初始业务数据', async () => {
    await reset();
    assert((await visibleUnnamedControls()).length === 0, `FDE 存在未命名控件：${(await visibleUnnamedControls()).join(', ')}`);
    await click('#btn-new-project');
    assert((await visibleUnnamedControls()).length === 0, '新建弹窗存在未命名控件');
    eq(await activeId(), 'new-project-name', '新建弹窗初始焦点');
    await click('#modal-dialog [data-action="close-modal"]');
    eq(await browser.evaluate(`document.getElementById('modal-dialog').open`), false, '取消后弹窗应关闭');
    eq(await activeId(), 'btn-new-project', '取消新建弹窗后的焦点');
    await click('#dsh-open-inspection');
    eq(await activeId(), 'btn-dsh-open-handoff', '交接弹窗初始焦点');
    await click('#modal-dialog [data-action="close-modal"]');
    eq(await activeId(), 'dsh-open-inspection', '取消交接弹窗后的焦点');
    await click('#proto-tab-center');
    assert((await visibleUnnamedControls()).length === 0, '应用中心存在未命名控件');
    await click('#app-open-inspection');
    assert((await visibleUnnamedControls()).length === 0, '运行态存在未命名控件');
    await click('#btn-exit-runtime');
    await click('.center-page [data-action="reset-demo"]');
    assert(await exists('.proto-window[data-module="fde"]'), '重置演示后应回到 FDE 初始状态');
    eq(await count('.project-card'), 6, '重置后项目数');
    eq(await count('.app-card'), 0, '重置后不应留在应用中心');
    await click('#proto-tab-center');
    eq(await count('.app-card'), 4, '重置后应用数应恢复为 4');
    eq(await count('[data-app-card="app-supplier"]'), 0, '重置后不应保留本轮发布的新应用');
  });

  await check(16, '390×844 移动端 FDE 与导航：无横向溢出，工作区交接替代旧会话栏', async () => {
    await reset(390, 844);
    await assertNoHorizontalOverflow('移动端 FDE');
    const windowBox = await rect('.proto-window');
    assert(windowBox.left >= 0 && windowBox.right <= 390 && windowBox.width <= 390, `移动端 FDE 窗口超出视口：${JSON.stringify(windowBox)}`);
    const card = await rect('.project-card');
    assert(card.left >= 0 && card.right <= 390, '移动端项目卡越界');
    const boundary = await rect('.boundary-pair');
    assert(boundary.left >= 0 && boundary.right <= 390, `FDE 移动端边界提示被裁切：${JSON.stringify(boundary)}`);
    assert(await exists('#proto-tab-fde') && await exists('#proto-tab-center'), '移动端模块切换缺失');
    eq(await count('.global-nav, .dsh-workspace, #btn-new-session'), 0, '移动端 FDE 不应出现平台旧侧栏或 DSH 会话');
    await snap('27-mobile-fde.png');
    await click('#proto-tab-center');
    await assertNoHorizontalOverflow('移动端应用中心');
    const grid = await browser.evaluate(`getComputedStyle(document.querySelector('.app-grid')).gridTemplateColumns.split(' ').length`);
    eq(grid, 1, '移动端应用卡应单列');
    const appCards = await browser.evaluate(`Array.from(document.querySelectorAll('.app-card')).map(el => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) }; })`);
    eq(appCards.length, 4, '移动端应用卡数量');
    assert(appCards.every(x => x.left >= 0 && x.right <= 390), '移动端应用卡越过视口');
    await snap('28-mobile-application-center.png');
  });

  await check(17, '390×844 移动端进入独立运行窗口：默认业务前台，五管理页签可达且无横向溢出', async () => {
    await reset(390, 844);
    await click('#proto-tab-center');
    await click('#app-open-inspection');
    const stage = await browser.evaluate(`(() => { const r = document.querySelector('.runtime-screen').getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; })()`);
    assert(stage.left === 0 && stage.right === 390 && stage.top === 0 && stage.bottom === 844, `移动端运行态应铺满视口：${JSON.stringify(stage)}`);
    assert((await text('.runtime-screen')).includes('设备巡检助手') && (await text('.runtime-screen')).includes('返回应用中心'), '移动端运行态缺少应用名或退出入口');
    await assertNoHorizontalOverflow('移动端运行业务前台');
    await snap('29-mobile-runtime-business.png');
    await click('#btn-open-agent-inspection');
    const mobileAgent = await browser.evaluate(`(() => { const box = (selector) => { const r = document.querySelector(selector).getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width) }; }; return { overlay: box('.agent-overlay'), drawer: box('.agent-drawer') }; })()`);
    assert(mobileAgent.overlay.left === 0 && mobileAgent.overlay.right === 390 && mobileAgent.overlay.top === 0 && mobileAgent.overlay.bottom === 844, `移动端应用 Agent 遮罩应贴合满屏运行窗口：${JSON.stringify(mobileAgent)}`);
    assert(mobileAgent.drawer.left === 0 && mobileAgent.drawer.right === 390 && mobileAgent.drawer.top === 0 && mobileAgent.drawer.bottom === 844, `移动端应用 Agent 抽屉应铺满视口：${JSON.stringify(mobileAgent)}`);
    await assertNoHorizontalOverflow('移动端应用 Agent 抽屉');
    await click('[data-action="close-agent"]');
    await click('#mode-admin');
    await assertNoHorizontalOverflow('移动端运行管理');
    const tabs = await browser.evaluate(`Array.from(document.querySelectorAll('.admin-nav button')).map(el => { const r = el.getBoundingClientRect(); return { id: el.id, left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) }; })`);
    eq(tabs.length, 5, '移动端运行管理页签数');
    assert(tabs.every(x => x.left >= 0 && x.right <= 390 && x.width > 0), `移动端管理页签越界：${JSON.stringify(tabs)}`);
    assert((await text('.runtime-page')).includes('服务与运行概览'), '移动端未显示运行概览');
    await snap('30-mobile-runtime-admin.png');
    const reachability = await browser.evaluate(`(() => { const scroller = document.querySelector('.runtime-scroll'); const btn = document.getElementById('btn-service-toggle'); btn.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = btn.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, scrollable: scroller.scrollHeight > scroller.clientHeight }; })()`);
    await browser.wait(160);
    assert(reachability.left >= 0 && reachability.right <= 390 && reachability.top >= 0 && reachability.bottom <= 844, `移动端管理操作不可见：${JSON.stringify(reachability)}`);
    await click('#admin-tab-agent');
    await assertNoHorizontalOverflow('移动端应用 Agent 配置');
    const form = await rect('#agent-config-form');
    assert(form.left >= 0 && form.right <= 390, `移动端 Agent 配置表单越界：${JSON.stringify(form)}`);
    await snap('31-mobile-runtime-agent.png');
  });

  await check(18, '390×844 移动端交接弹窗与新建交付项目表单不溢出、操作按钮在视口内', async () => {
    await reset(390, 844);
    await click('#dsh-open-inspection');
    eq(await browser.evaluate(`document.getElementById('modal-dialog').open`), true, '移动端交接弹窗未打开');
    const h = await rect('.dsh-handoff-card');
    assert(h.left >= 0 && h.right <= 390 && h.width > 300, `移动端交接弹窗越界：${JSON.stringify(h)}`);
    const confirm = await rect('#btn-dsh-open-handoff');
    assert(confirm.left >= 0 && confirm.right <= 390, '移动端交接确认按钮越界');
    await assertNoHorizontalOverflow('移动端 DSH 交接弹窗');
    await snap('32-mobile-dsh-handoff.png');
    await click('#modal-dialog [data-action="close-modal"]');
    await click('#btn-new-project');
    const n = await rect('.new-project-card, .modal-card');
    assert(n.left >= 0 && n.right <= 390 && n.width > 300, `移动端新建项目弹窗越界：${JSON.stringify(n)}`);
    const submit = await browser.evaluate(`(() => { const b = document.querySelector('#new-project-form button[type="submit"]'); b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; })()`);
    assert(submit.left >= 0 && submit.right <= 390 && submit.top >= 0 && submit.bottom <= 844, `移动端新建项目提交按钮越界：${JSON.stringify(submit)}`);
    await assertNoHorizontalOverflow('移动端新建项目弹窗');
    await snap('33-mobile-new-project-modal.png');
    await click('#new-project-form button[type="submit"]');
    assert((await text('#project-name-error')).includes('请填写项目名称'), '移动端新建项目校验不可用');
  });

  await check(19, '1024×768 FDE 有界窗口、应用中心与运行管理保持可用，管理操作可滚动抵达', async () => {
    await reset(1024, 768);
    await assertNoHorizontalOverflow('1024 FDE');
    const w = await rect('.proto-window');
    assert(w.left >= 16 && w.right <= 1008 && w.top >= 10 && w.bottom <= 758, `1024 FDE 有界窗口超出视口：${JSON.stringify(w)}`);
    assert(await exists('#btn-new-project') && await exists('#project-filter-all'), '1024 FDE 操作缺失');
    await snap('34-fde-1024.png');
    await click('#proto-tab-center');
    await assertNoHorizontalOverflow('1024 应用中心');
    const columns = await browser.evaluate(`getComputedStyle(document.querySelector('.app-grid')).gridTemplateColumns.split(' ').length`);
    assert(columns === 2, `1024 应用中心应切换为两列，实际 ${columns}`);
    await snap('35-application-center-1024.png');
    await click('#app-open-inspection');
    await click('#mode-admin');
    await assertNoHorizontalOverflow('1024 运行管理');
    const reach = await browser.evaluate(`(() => { const btn = document.getElementById('btn-service-toggle'); btn.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = btn.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }; })()`);
    await browser.wait(160);
    assert(reach.left >= 0 && reach.right <= 1024 && reach.top >= 0 && reach.bottom <= 768 && reach.sw === reach.cw, `1024 管理操作不可达或越界：${JSON.stringify(reach)}`);
    await snap('36-runtime-admin-1024-reachable.png');
  });

  await check(20, '全流程浏览器控制台零 error、零未捕获异常', async () => {
    assert(browser.pageErrors.length === 0, `存在未捕获异常：${browser.pageErrors.join(' | ')}`);
    const errs = browser.consoleMessages.filter(m => m.type === 'error');
    assert(errs.length === 0, `存在 console.error：${JSON.stringify(errs)}`);
  });

  await browser.close();
}

async function clipSafe(stage) {
  assert(stage && stage.sw <= stage.vw && stage.sh <= stage.vh && stage.sw > 0 && stage.sh > 0, '独立运行容器超出视口');
}

(async () => {
  try {
    await main();
  } catch (error) {
    checks.push({ id: 999, title: '测试运行器异常', status: 'failed', error: error.stack || String(error) });
    console.error('RUNNER ERROR', error);
    if (browser) { try { await browser.close(); } catch (closeError) { console.error('CLOSE ERROR', closeError.message); } }
  }
  const total = checks.filter(c => c.id !== 999).length;
  const passed = checks.filter(c => c.status === 'passed').length;
  const failed = checks.filter(c => c.status !== 'passed').length;
  const generatedAt = new Date().toISOString();
  const report = {
    prototype: 'MetaOntoOS 应用交付原型（FDE 交付目录 / DSH 原工作区交接 / 应用中心有界独立运行窗口）',
    revision: '2026-12-22-approved-bounded-ui-polish',
    generatedAt,
    result: { total, passed, failed },
    boundary: '离线、单文件、仅内存状态的交互原型；不启动真实 DSH，不调用模型，不写入真实业务库。',
    artifact: { path: 'docs/prototypes/application-generation-demo.html', bytes: fs.statSync(OUTPUT).size, sha256: buildHash, sourceSha256: buildHash ? { app: sha256(path.join(SOURCE, 'app.js')), styles: sha256(path.join(SOURCE, 'styles.css')), template: sha256(path.join(SOURCE, 'template.html')) } : {} },
    browser: browser ? { executable: browser.version && browser.version.Browser, viewports: ['1440x1000', '1024x768', '390x844'] } : {},
    screenshots,
    checks
  };
  fs.writeFileSync(path.join(REPORT_DIR, 'verification-report.json'), JSON.stringify(report, null, 2) + '\n');
  const lines = [
    '# 应用交付原型验证报告', '',
    `- 时间：${generatedAt}`,
    `- 结果：**${passed}/${total} 通过**，失败 ${failed}`,
    `- 产物：\`docs/prototypes/application-generation-demo.html\`（${report.artifact.bytes} bytes）`,
    `- SHA-256：\`${buildHash}\``,
    '- 边界：离线单文件交互原型；不启动真实 DSH、不调用模型、不写入真实业务系统。', '',
    '## 检查结果', '', '| # | 检查项 | 结果 |', '| --- | --- | --- |',
    ...checks.map(c => `| ${String(c.id).padStart(2, '0')} | ${c.title.replace(/\|/g, '\\|')} | ${c.status === 'passed' ? '通过' : '失败：' + String(c.error || '').replace(/\|/g, '\\|').replace(/\n/g, ' ')} |`), '',
    '## 截图', '', ...screenshots.map(s => `- [${s.split('/').pop()}](${s})`), ''
  ];
  fs.writeFileSync(path.join(REPORT_DIR, 'verification-report.md'), lines.join('\n'));
  console.log(`\nRESULT ${passed}/${total} passed · ${report.artifact.bytes} bytes · ${failed} failed · ${screenshots.length} screenshots`);
  if (failed > 0) process.exitCode = 1;
})();
