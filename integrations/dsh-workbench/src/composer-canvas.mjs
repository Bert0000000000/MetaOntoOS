// Presentation-only enhancements for the current main canvas. Native dsh DOM
// stays in place; prototype bytes, route state and business drafts are untouched.
const SCROLL_MARKER = 'data-metaontoos-composer-scroll';
const FRAME_MARKER = 'data-metaontoos-composer-canvas';
const CLEARANCE = '--metaontoos-composer-clearance';
const frameCss = `
html[${FRAME_MARKER}] #main-content::after{content:"";display:block;flex:none;grid-column:1/-1;height:var(${CLEARANCE},0px);pointer-events:none}
html[${FRAME_MARKER}]{scroll-padding-bottom:var(${CLEARANCE},0px)}
`;

/** Follow first-party module navigation and give its scrollable content room. */
export function observeComposerCanvas(main, schedule) {
  let documentOwner;
  let content;
  let nativeScroll;
  let nativeMarker;
  let nativeClearance;
  let disposeDocument;
  let clearance = 0;
  let disposed = false;
  let frame;
  let home;

  function bindDocument() {
    if (disposed) return;
    disposeDocument?.();
    disposeDocument = undefined;
    documentOwner = undefined;
    content = undefined;
    // The selector is our own main iframe, never a third-party plugin frame.
    if (!frame) return;
    let doc;
    try {
      doc = frame.contentDocument;
      const inlineHome = frame.closest('[data-metaontoos-orbit-home="true"]')
        && doc?.documentElement.getAttribute('data-metaontoos-platform-orbit') === 'true'
        && doc.defaultView?.origin === window.location.origin;
      if (!doc?.head || !doc.body || (!inlineHome && (doc.location.origin !== window.location.origin
        || !doc.location.pathname.startsWith('/metaontoos/')))) return;
    } catch { return; }
    documentOwner = doc;
    const root = doc.documentElement;
    const previousMarker = root.getAttribute(FRAME_MARKER);
    const previous = root.style.getPropertyValue(CLEARANCE);
    const priority = root.style.getPropertyPriority(CLEARANCE);
    const style = doc.createElement('style');
    style.dataset.metaontoosComposerCanvas = '';
    style.textContent = frameCss;
    root.setAttribute(FRAME_MARKER, '');
    root.style.setProperty(CLEARANCE, `${clearance}px`);
    doc.head.appendChild(style);
    const resize = new ResizeObserver(schedule);
    const selectContent = () => {
      const next = doc.getElementById('main-content') || doc.getElementById('orbit-app');
      if (next === content) return;
      if (content) resize.unobserve(content);
      content = next;
      if (content) resize.observe(content);
      schedule();
    };
    selectContent();
    const mutation = new MutationObserver(() => { selectContent(); schedule(); });
    mutation.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'open', 'hidden'] });
    doc.defaultView?.addEventListener('resize', schedule);
    disposeDocument = () => {
      mutation.disconnect();
      resize.disconnect();
      doc.defaultView?.removeEventListener('resize', schedule);
      style.remove();
      if (previousMarker === null) root.removeAttribute(FRAME_MARKER);
      else root.setAttribute(FRAME_MARKER, previousMarker);
      if (previous) root.style.setProperty(CLEARANCE, previous, priority);
      else root.style.removeProperty(CLEARANCE);
    };
    schedule();
  }

  function releaseNativeScroll() {
    if (!nativeScroll) return;
    if (nativeMarker === null) nativeScroll.removeAttribute(SCROLL_MARKER);
    else nativeScroll.setAttribute(SCROLL_MARKER, nativeMarker);
    if (nativeClearance) nativeScroll.style.setProperty(CLEARANCE, nativeClearance);
    else nativeScroll.style.removeProperty(CLEARANCE);
    nativeScroll = undefined;
  }

  function refreshCanvas() {
    if (disposed) return;
    const nextFrame = main.querySelector('[data-metaontoos-main] iframe');
    home = main.querySelector('.moo-home__content');
    if (frame !== nextFrame) {
      frame?.removeEventListener('load', bindDocument);
      frame = nextFrame;
      frame?.addEventListener('load', bindDocument);
      bindDocument();
    }
    if (frame || home) { releaseNativeScroll(); schedule(); return; }
    // Native non-chat panels can render asynchronously. A decorative spacer
    // follows their scrollport without replacing or moving native children.
    const candidates = [...main.querySelectorAll('main, section, div')];
    const nextScroll = main.querySelector('[data-metaontoos-scroll]') || candidates.find(node => {
      const style = getComputedStyle(node);
      return /^(auto|scroll)$/.test(style.overflowY)
        && style.visibility !== 'hidden' && style.visibility !== 'collapse'
        && node.clientHeight >= main.clientHeight * .5
        && node.clientWidth >= Math.min(480, main.clientWidth * .65)
        && !(style.display === 'flex' && style.flexDirection === 'row');
    });
    if (nativeScroll !== nextScroll) {
      releaseNativeScroll();
      nativeScroll = nextScroll;
      nativeMarker = nativeScroll?.getAttribute(SCROLL_MARKER) ?? null;
      nativeClearance = nativeScroll?.style.getPropertyValue(CLEARANCE);
      nativeScroll?.setAttribute(SCROLL_MARKER, '');
      nativeScroll?.style.setProperty(CLEARANCE, `${clearance}px`);
    }
    schedule();
  }
  const hostMutation = new MutationObserver(refreshCanvas);
  hostMutation.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'data-metaontoos-editing'] });
  refreshCanvas();

  return {
    horizontalBounds() {
      // A canvas can expose the region that stays visible beside its inspectors
      // (for example the ontology graph stage shrinks when the detail panel opens).
      const node = main.querySelector('[data-metaontoos-composer-bounds]') || home || content || main.querySelector('[data-metaontoos-input-bounds]') || nativeScroll;
      if (!node?.isConnected) return null;
      const box = node.getBoundingClientRect();
      const offset = documentOwner && frame ? frame.getBoundingClientRect().left : 0;
      return box.width > 0 ? { left: offset + box.left, right: offset + box.right } : null;
    },
    setClearance(value) {
      if (clearance === value) return;
      clearance = value;
      if (documentOwner) documentOwner.documentElement.style.setProperty(CLEARANCE, `${value}px`);
      else nativeScroll?.style.setProperty(CLEARANCE, `${value}px`);
    },
    inputBlocked() {
      if (main.querySelector('[data-metaontoos-editing="true"]')) return true;
      const body = documentOwner?.body;
      if (!body) return false;
      if (body.classList.contains('modal-open') || body.classList.contains('drawer-open')) return true;
      return [...body.querySelectorAll('dialog[open], [aria-modal="true"], #drawer-backdrop')].some(node =>
        node.getClientRects().length > 0 && documentOwner.defaultView?.getComputedStyle(node).visibility !== 'hidden');
    },
    dispose() {
      disposed = true;
      hostMutation.disconnect();
      frame?.removeEventListener('load', bindDocument);
      disposeDocument?.();
      releaseNativeScroll();
    },
  };
}
