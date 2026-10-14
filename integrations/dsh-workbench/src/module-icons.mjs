import { createModuleIcon } from './icons.mjs';

const pages = { objects: 'object', graph: 'ontology', semantics: 'semantic', actions: 'flow', bindings: 'binding', versions: 'history' };
const styles = `
.object-tree-row .object-item-icon[data-metaontoos-icon-slot]::before{content:none}
.object-tree-row .object-item-icon svg[data-metaontoos-icon]{display:block;width:16px;height:16px}
.module-number[data-metaontoos-icon-slot]{display:inline-flex;align-items:center;justify-content:center;font-size:0}
.object-tree-toggle svg[data-metaontoos-icon]{display:block;margin:auto}
`;

/** Presentation only: keep the immutable prototype and its data/event handlers intact. */
export function bindModuleIcons(frame) {
  if (!frame) return () => {};
  let disposeDocument;
  const bind = () => {
    disposeDocument?.();
    disposeDocument = undefined;
    let doc;
    try {
      doc = frame.contentDocument;
      if (!doc?.body || !doc.head || doc.location.origin !== window.location.origin || !doc.location.pathname.startsWith('/metaontoos/')) return;
    } catch { return; }
    const view = doc.defaultView;
    const style = doc.createElement('style');
    style.dataset.metaontoosModuleIcons = '';
    style.textContent = styles;
    doc.head.appendChild(style);
    let pending = 0;
    const replace = (node, name, size) => {
      if (node.dataset.metaontoosIconSlot === name && node.firstElementChild?.getAttribute('data-metaontoos-icon') === name) return;
      node.replaceChildren(createModuleIcon(doc, name, size));
      node.dataset.metaontoosIconSlot = name;
    };
    const render = () => {
      pending = 0;
      for (const node of doc.querySelectorAll('.object-item-icon')) replace(node, 'object', 16);
      for (const node of doc.querySelectorAll('#module-nav button[data-page] .module-number')) {
        const name = pages[node.closest('button').dataset.page];
        if (name) replace(node, name, 18);
      }
      for (const node of doc.querySelectorAll('.object-tree-toggle')) {
        const expanded = node.closest('[role="treeitem"]')?.getAttribute('aria-expanded') === 'true';
        replace(node, expanded ? 'chevron-down' : 'chevron-right', 14);
      }
    };
    const observer = new MutationObserver(() => { if (!pending) pending = view.requestAnimationFrame(render); });
    observer.observe(doc.body, { childList: true, subtree: true });
    render();
    disposeDocument = () => { observer.disconnect(); if (pending) view.cancelAnimationFrame(pending); style.remove(); };
  };
  frame.addEventListener('load', bind);
  bind();
  return () => { frame.removeEventListener('load', bind); disposeDocument?.(); };
}
