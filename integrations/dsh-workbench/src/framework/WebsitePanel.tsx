import React, { useEffect, useRef } from 'react';

/** Reuse the formal website while the native shell and current Session stay resident. */
export function WebsitePanel({ onOpenWorkbench }: { onOpenWorkbench: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    let unbind: (() => void) | undefined;
    const bind = () => {
      unbind?.();
      unbind = undefined;
      let doc: Document | null;
      try {
        doc = node.contentDocument;
        if (!doc || doc.location.origin !== window.location.origin || doc.location.pathname !== '/' && !doc.location.pathname.startsWith('/website/')) return;
      } catch { return; }
      const click = (event: MouseEvent) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const target = event.target as Node | null;
        const element = target?.nodeType === 1 ? target as Element : target?.parentElement;
        const link = element?.closest('a[href]');
        if (!link) return;
        const url = new URL(link.getAttribute('href')!, doc.baseURI);
        if (url.origin !== window.location.origin || !['/workbench','/login','/website/login'].includes(url.pathname.replace(/\/$/, ''))) return;
        event.preventDefault();
        onOpenWorkbench();
      };
      doc.addEventListener('click', click);
      unbind = () => doc.removeEventListener('click', click);
    };
    node.addEventListener('load', bind);
    bind();
    return () => { node.removeEventListener('load', bind); unbind?.(); };
  }, [onOpenWorkbench]);

  return <section className="moo-website-panel" data-testid="platform-website" data-metaontoos-main="WEBSITE" aria-label="官方网站">
    <iframe ref={frame} src="/" title="HuntianOS 官方网站" referrerPolicy="same-origin" />
  </section>;
}
