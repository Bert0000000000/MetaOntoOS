import React, { useRef, useEffect, useState } from 'react';
import { centers, prototypeUrl, frameName } from './navigation.mjs';
import { registerConversationDock } from './conversation-dock.mjs';
import { PlatformIcon } from './icons.mjs';
import { bindModuleIcons } from './module-icons.mjs';

export const inject = ['slots', 'sidebarRight', 'sidebarRightTabs', 'sessions', 'uiWorkspace', 'layout'];
const h = React.createElement;
const button = { background: 'transparent', color: 'inherit', border: '1px solid transparent', borderRadius: 7, font: 'inherit', cursor: 'pointer', textAlign: 'left', padding: '7px 8px', width: '100%' };

// Apply the same tree appearance when the Host serves an older immutable module snapshot.
const ontologyTreeCss = `
.object-tree-toggle { min-height: 28px; }
.object-tree-leaf { position: relative; z-index: 1; align-self: center; flex: 0 0 24px; width: 24px; height: 28px; border: 1px solid #c9cedd; border-radius: 5px; color: #67718d; background: #f5f6fb; }
.object-tree-leaf::after { position: absolute; top: 50%; left: 50%; width: 8px; height: 0; border: 0; border-top: 2px solid currentColor; border-radius: 0; background: none; content: ''; transform: translate(-50%, -50%); }
.object-tree-row[aria-selected="true"] > .object-tree-leaf, .object-tree-row[aria-selected="true"] > .object-tree-toggle { border-color: #b6a9eb; color: var(--accent); background: #f4f1fd; }
.object-tree-leaf.root-leaf::after { display: block; }
.object-tree-row .object-item-icon { width: 25px; height: 25px; font-size: 0; }
.object-tree-row .object-item-icon svg { display: block; }
.object-tree-row .object-item-icon::before { content: none; }
`;
function alignOntologyTree(event) {
  const doc = event.currentTarget.contentDocument;
  if (!doc?.head) return;
  let style = doc.getElementById('metaontoos-ontology-tree-alignment');
  if (!style) { style = doc.createElement('style'); style.id = 'metaontoos-ontology-tree-alignment'; doc.head.appendChild(style); }
  style.textContent = ontologyTreeCss;
}

const moduleNavCss = `
.metaontoos-module-topbar{box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:16px;flex:none;min-height:54px;padding:10px 24px;border-bottom:1px solid var(--dsw-alias-border-l3,#ddd);background:var(--dsw-alias-bg-base,#fff)}
.metaontoos-module-breadcrumb{flex:1;min-width:0;color:var(--dsw-alias-label-secondary,#666);font-size:12px}
.metaontoos-module-breadcrumb ol{display:flex;align-items:center;min-width:0;gap:10px;margin:0;padding:0;list-style:none}
.metaontoos-module-breadcrumb li{display:flex;align-items:center;gap:10px;min-width:0}
.metaontoos-module-breadcrumb li+li::before{content:"/";flex:none;color:var(--dsw-alias-label-tertiary,#999)}
.metaontoos-module-breadcrumb li:not(:last-child){flex:none}
.metaontoos-module-breadcrumb li:last-child{color:var(--dsw-alias-label-primary,#222);font-weight:500}
.metaontoos-module-breadcrumb span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.metaontoos-module-topbar>button{flex:none}
.metaontoos-module-unavailable{display:flex;flex-direction:column;flex:1;min-height:0;min-width:0;overflow-y:auto;padding:clamp(24px,5vw,64px);box-sizing:border-box;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-module-platform)}
.metaontoos-module-unavailable-content{width:100%;margin:auto;text-align:center}
[data-metaontoos-main="DATA"],[data-metaontoos-main="AI"],[data-metaontoos-main="APP"],[data-metaontoos-main="SHARED"]{box-sizing:border-box;padding-bottom:var(--metaontoos-composer-clearance,0px)}
.metaontoos-module-unavailable h1{font-size:24px;margin:16px 0 8px}.metaontoos-module-unavailable p{font-size:14px;color:var(--dsw-alias-label-secondary)}
@media(max-width:600px){.metaontoos-module-topbar{min-height:48px;padding:9px 14px;gap:8px}.metaontoos-module-breadcrumb ol,.metaontoos-module-breadcrumb li{gap:7px}}
`;
const breadcrumbSelector = '#main-content .breadcrumb, #main-content #breadcrumb';

function ModuleMain({ sessionId, center, selectConversation }) {
  const ref = useRef(null);
  useEffect(() => bindModuleIcons(ref.current), [center]);
  const [breadcrumbs, setBreadcrumbs] = useState([center.name]);
  useEffect(() => {
    const frame = ref.current;
    if (!frame) return undefined;
    let disposeDocument;
    const bind = () => {
      disposeDocument?.();
      disposeDocument = undefined;
      let doc;
      try {
        doc = frame.contentDocument;
        if (!doc?.head || !doc.body || doc.location.origin !== window.location.origin
          || !doc.location.pathname.startsWith('/metaontoos/')) return;
      } catch { return; }
      const root = doc.documentElement;
      const previousMarker = root.getAttribute('data-metaontoos-top-breadcrumb');
      const style = doc.createElement('style');
      style.dataset.metaontoosTopBreadcrumb = '';
      style.textContent = 'html[data-metaontoos-top-breadcrumb] #main-content .breadcrumb,html[data-metaontoos-top-breadcrumb] #main-content #breadcrumb{display:none!important}';
      root.setAttribute('data-metaontoos-top-breadcrumb', '');
      doc.head.appendChild(style);
      const read = () => {
        // textContent remains readable after hiding the source breadcrumb. Use
        // React text children, never copy markup or bind prototype actions.
        const text = doc.querySelector(breadcrumbSelector)?.textContent?.trim() ?? '';
        const parts = text.split(/\s*\/\s*/).map(part => part.replace(/\s+/g, ' ').trim()).filter(Boolean);
        const next = parts.length ? parts : [center.name];
        setBreadcrumbs(current => current.length === next.length && current.every((part, index) => part === next[index]) ? current : next);
      };
      read();
      const observer = new MutationObserver(read);
      observer.observe(doc.body, { childList: true, subtree: true, characterData: true });
      disposeDocument = () => {
        observer.disconnect();
        style.remove();
        if (previousMarker === null) root.removeAttribute('data-metaontoos-top-breadcrumb');
        else root.setAttribute('data-metaontoos-top-breadcrumb', previousMarker);
      };
    };
    frame.addEventListener('load', bind);
    bind();
    return () => { frame.removeEventListener('load', bind); disposeDocument?.(); };
  }, [center]);

  return h('section', { 'data-testid': 'metaontoos-module-main', 'data-metaontoos-main': center.id, style: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, minWidth: 0 } },
    h('header', { className: 'metaontoos-module-topbar' },
      h('nav', { className: 'metaontoos-module-breadcrumb', 'aria-label': '面包屑', 'data-testid': 'metaontoos-module-breadcrumb' },
        h('ol', null, breadcrumbs.map((part, index) => h('li', { key: index, 'aria-current': index === breadcrumbs.length - 1 ? 'page' : undefined }, h('span', { title: part }, part))))),
      center.id === 'ONTO' ? null : h('button', { type: 'button', onClick: selectConversation, style: { ...button, width: 'auto' } }, '返回对话')),
    h('iframe', { ref, name: frameName(sessionId || 'workspace', `main-${center.id}`), src: prototypeUrl(center.id), onLoad: center.id === 'ONTO' ? alignOntologyTree : undefined, title: `${center.name} · HuntianOS`, style: { flex: 1, width: '100%', minHeight: 0, border: 0 }, referrerPolicy: 'same-origin' }));
}

function UnavailableMain({ center }) {
  return h('section', { 'data-metaontoos-main': center.id, 'data-testid': 'metaontoos-module-main', style: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, minWidth: 0 } },
    h('header', { className: 'metaontoos-module-topbar' }, h('nav', { className: 'metaontoos-module-breadcrumb', 'aria-label': '面包屑' }, center.name)),
    h('div', { className: 'metaontoos-module-unavailable', 'data-metaontoos-scroll': center.id, 'data-metaontoos-input-bounds': '' },
      h('div', { className: 'metaontoos-module-unavailable-content', role: 'status' }, h(PlatformIcon, { name: center.icon, size: 32 }), h('h1', null, center.name), h('p', null, '此功能暂未开放。'))));
}

export function apply(ctx, { mainPages = {}, prototypeMode = true, framePage = /** @type {((center: string, Page: any) => any) | null} */ (null) } = {}) {
  const frames = new Map();
  registerConversationDock(ctx);
  ctx.effect(() => {
    const style = document.createElement('style');
    style.dataset.metaontoosModuleNavigation = '';
    style.textContent = moduleNavCss;
    document.head.appendChild(style);
    return () => style.remove();
  });

  for (const [index, center] of centers.entries()) {
    const kind = `metaontoos-${center.id}`;
    const id = `@metaontoos/dsh-workbench/${center.id}`;
    const panelId = `metaontoos-center-${center.id}`;
    const pageSlot = `metaontoos.main.${center.id}`;
    ctx.effect(() => ctx.slots.inject('main', function* () {
      yield ctx.slots.register({ name: 'main', key: panelId, children: { [pageSlot]: { kind: 'single', scope: 'session-maybe' } } }, ({ renderSlot }) => renderSlot(pageSlot, {}));
      yield ctx.slots.register({ name: pageSlot }, ({ sessionId }) => {
        const props = { sessionId, center, selectConversation: () => ctx.layout.selectPanel(null) };
        const RawPage = mainPages[center.id];
        const Page = RawPage && framePage ? framePage(center.id, RawPage) : RawPage;
        return Page ? h(Page, { key: sessionId || 'workspace', sessionId }) : h(prototypeMode ? ModuleMain : UnavailableMain, props);
      });
    }));
    // Production MetaOntoOS owns its top switcher (PlatformNavigation).
    // Re-listing the same five centers in the host sidebar duplicates navigation;
    // prototype mode retains the legacy entries for its embedded shell tests.
    if (prototypeMode) {
      ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: panelId, label: center.name, order: -50 + index }, () => h('span', { 'data-testid': panelId, style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 18, height: 18 } }, h(PlatformIcon, { name: center.icon, size: 18 })))));
    }
    ctx.effect(() => ctx.sidebarRightTabs.register({ id, kind, keepMounted: true, title: () => center.name, guide: [{ id: center.id, order: 100, title: () => center.name, description: () => prototypeMode ? '打开 HuntianOS 模块原型' : `打开${center.name}` }] }));
    function Page({ sessionId, useTabInfo }) {
      const { tab } = useTabInfo();
      const ref = useRef(null);
      useEffect(() => { const key = `${sessionId}:${tab.id}`; frames.set(key, ref); const stopIcons = bindModuleIcons(ref.current); return () => { stopIcons(); frames.delete(key); }; }, [sessionId, tab.id]);
      return h('section', { style: { height: '100%', width: '100%', minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }, 'data-metaontoos-page': center.id },
        h('div', { style: { flex: 'none', fontSize: 11, padding: '5px 10px', color: 'var(--dsw-alias-label-secondary,#666)', borderBottom: '1px solid var(--dsw-alias-border-l3,#ddd)' } }, 'HuntianOS 模块原型 · 示例数据；企业登录与业务接口待接入'),
        h('iframe', { ref, name: frameName(sessionId, tab.id), src: prototypeUrl(center.id), onLoad: center.id === 'ONTO' ? alignOntologyTree : undefined, title: `${center.name} · HuntianOS`, style: { flex: 1, width: '100%', height: '100%', minHeight: 0, border: 0 }, referrerPolicy: 'same-origin' }),
      );
    }
    function BusinessTab() {
      return h('section', { style: { padding: 24 }, 'data-metaontoos-page': center.id },
        h('p', null, '在主工作区中使用业务功能。'),
        h('button', { type: 'button', onClick: () => ctx.layout.selectPanel(panelId), style: { ...button, width: 'auto' } }, `打开${center.name}`));
    }
    ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({ name: 'sidebar.right.pane.tab', key: id }, prototypeMode ? Page : BusinessTab)));
    ctx.effect(() => ctx.sidebarRight.registerCloseHandler(kind, (sessionId, tab) => {
      const frame = frames.get(`${sessionId}:${tab.id}`)?.current;
      if (frame?.contentWindow?.MetaOntoOSEmbed?.hasUnsavedChanges()) {
        window.alert('请先在模块内保存或放弃未保存的修改，再关闭页签。');
        throw new Error('HuntianOS：未保存修改，页签已保留。');
      }
    }));
  }
}
