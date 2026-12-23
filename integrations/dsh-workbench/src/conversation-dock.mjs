import React, { createContext, useContext, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { observeComposerCanvas } from './composer-canvas.mjs';

const h = React.createElement;
const DOCK_SLOT = 'metaontoos.conversation.dock';
const DockPresentation = createContext(false);
// Keep the compact card above bottom-pinned page controls (for example the
// ontology graph zoom/reset bar). The seat also contains an interactive footer
// and bottom padding, hence we measure the card edge instead of guessing it.
const COMPACT_BOTTOM_INSET = 80;

// The shell overlay sits above native resize handles. Expanded content leaves
// a pointer-transparent 4px gutter next to the native 8px rightbar handle.
const css = `
.metaontoos-chat-dock{box-sizing:border-box;display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#222);border-top:1px solid var(--dsw-alias-border-l3,#ddd);font:inherit}
.metaontoos-chat-dock[data-presentation="expanded"]{position:fixed;z-index:10;border-top:0;border-left:1px solid var(--dsw-alias-border-l3,#ddd);padding-left:4px;pointer-events:none}
.metaontoos-chat-dock[data-presentation="expanded"]>.metaontoos-chat-dock-header,.metaontoos-chat-dock[data-presentation="expanded"]>.metaontoos-chat-dock-body{pointer-events:auto}
.metaontoos-chat-dock[data-presentation="compact"]{position:fixed;z-index:10;border:0;background:transparent;overflow:visible;pointer-events:none}
.metaontoos-chat-dock[data-presentation="compact"]>.metaontoos-chat-dock-header{display:none}
.metaontoos-chat-dock[data-presentation="compact"]>.metaontoos-chat-dock-body{pointer-events:none}
.metaontoos-chat-dock[data-presentation="compact"] [data-conversation-content]{--dsh-composer-card-max-width:100%;--dsh-composer-side-clearance:0px}
.metaontoos-chat-dock[data-presentation="compact"] [data-conversation-scroll]{flex:none;overflow:visible;margin-right:0;scrollbar-gutter:auto}
.metaontoos-chat-dock[data-presentation="compact"] [data-composer-seat]{--dsh-composer-text-max-height:64px;background:transparent;pointer-events:none}
.metaontoos-chat-dock[data-presentation="compact"] [data-composer-card]{pointer-events:auto}
.metaontoos-chat-dock[data-presentation="compact"] [data-composer-dock]{pointer-events:none}
.metaontoos-chat-dock[data-presentation="compact"] [data-composer-dock] :is(a,button,input,select,textarea,[role="button"],[tabindex]:not([tabindex="-1"])){pointer-events:auto}
.metaontoos-chat-dock[data-presentation="compact"] .metaontoos-chat-dock-empty{pointer-events:auto;padding:12px;gap:8px;line-height:1.5;border:1px solid var(--dsw-alias-border-l3,#ddd);border-radius:16px;background:var(--dsw-alias-bg-base,#fff);box-shadow:0 8px 24px #00000014}
.metaontoos-chat-dock-expand{display:grid;place-items:center;flex:none;width:28px;height:28px;padding:0;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary,#666);cursor:pointer;pointer-events:auto}
.metaontoos-chat-dock-expand:hover{background:var(--dsw-alias-interactive-bg-hover,#eee);color:var(--dsw-alias-label-primary,#222)}
.metaontoos-chat-dock-expand:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#526dbe);outline-offset:2px}
.moo-home__content::after,[data-metaontoos-composer-scroll]::after{content:"";display:block;flex:none;grid-column:1/-1;height:var(--metaontoos-composer-clearance,0px);pointer-events:none}
.moo-home,[data-metaontoos-composer-scroll]{scroll-padding-bottom:var(--metaontoos-composer-clearance,0px)}
.metaontoos-chat-dock-header{box-sizing:border-box;display:flex;align-items:center;gap:10px;flex:none;min-height:38px;padding:5px 12px;border-bottom:1px solid var(--dsw-alias-border-l3,#ddd);font-size:12px}
.metaontoos-chat-dock-title{font-size:13px;font-weight:600;white-space:nowrap}
.metaontoos-chat-dock-session{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary,#666)}
.metaontoos-chat-dock-button{box-sizing:border-box;flex:none;background:transparent;color:inherit;border:1px solid var(--dsw-alias-border-l3,#ddd);border-radius:6px;padding:4px 8px;font:inherit;cursor:pointer;white-space:nowrap}
.metaontoos-chat-dock-button:hover{background:var(--dsw-alias-interactive-bg-hover,#eee)}
.metaontoos-chat-dock-button:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#526dbe);outline-offset:2px}
.metaontoos-chat-dock-button:disabled{cursor:default;opacity:.6}
.metaontoos-chat-dock-body{display:flex;flex-direction:column;flex:1;min-height:0;min-width:0;overflow:hidden}
.metaontoos-chat-dock-transcript{display:flex;flex-direction:column;flex:1;min-height:0;min-width:0}
.metaontoos-chat-dock-transcript[hidden]{display:none!important}
.metaontoos-chat-dock-empty{box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;gap:12px;flex:1;min-height:0;overflow:auto;padding:16px;font-size:13px;line-height:1.6}
.metaontoos-chat-dock-empty p{margin:0;color:var(--dsw-alias-label-secondary,#666)}
.metaontoos-chat-dock-empty-actions{display:flex;flex-wrap:wrap;gap:8px}
`;

function createDockState() {
  let current = { expanded: false, rect: null, mainRect: null, anchorRect: null, composerHeight: 106, composerCardBottom: 106, canvasBlocked: false, occludedHeight: 0 };
  const listeners = new Set();
  return {
    getSnapshot: () => current,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    update(patch) {
      const next = { ...current, ...patch };
      if (next.expanded === current.expanded && sameRect(next.rect, current.rect)
        && sameRect(next.mainRect, current.mainRect) && sameRect(next.anchorRect, current.anchorRect)
        && next.composerHeight === current.composerHeight && next.composerCardBottom === current.composerCardBottom
        && next.canvasBlocked === current.canvasBlocked
        && next.occludedHeight === current.occludedHeight) return;
      current = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

function compactPosition(rect, anchor = rect, desiredHeight = 106, cardBottom = desiredHeight) {
  if (!rect) return { visibility: 'hidden', width: 0, height: 0 };
  const left = Math.max(rect.left, anchor?.left ?? rect.left);
  const right = Math.min(rect.left + rect.width, (anchor?.left ?? rect.left) + (anchor?.width ?? rect.width));
  const available = Math.max(0, right - left);
  const margin = available < 600 ? 12 : 24;
  const width = Math.min(800, Math.max(0, available - margin * 2));
  const bottom = rect.top + rect.height;
  const seatHeight = Math.max(0, desiredHeight);
  const cardEdge = Math.min(seatHeight, Math.max(0, cardBottom));
  // The native wrapper is pointer-transparent outside the card. Positioning
  // still keeps the whole seat inside the visible column whenever it fits.
  const top = Math.max(rect.top + margin, Math.min(bottom - margin - seatHeight, bottom - COMPACT_BOTTOM_INSET - cardEdge));
  const height = Math.min(seatHeight, Math.max(0, bottom - margin - top));
  return { left: left + (available - width) / 2, top, width, height, visibility: 'visible' };
}

function sameRect(left, right) {
  return left === right || Boolean(left && right
    && left.left === right.left && left.top === right.top
    && left.width === right.width && left.height === right.height);
}

function canvasClearance(presentation) {
  if (!presentation.mainRect) return 0;
  if (presentation.expanded) return presentation.occludedHeight;
  const position = compactPosition(presentation.mainRect, presentation.anchorRect, presentation.composerHeight, presentation.composerCardBottom);
  if (position.visibility !== 'visible') return presentation.occludedHeight;
  // Full-height content must also scroll past the part hidden by a keyboard.
  return Math.max(0, presentation.mainRect.top + presentation.mainRect.height - position.top) + presentation.occludedHeight;
}

/**
 * Keep the official Session view resident even while its transcript is hidden.
 * Besides Chat rendering, this seat owns the official draft-persistence binding.
 */
function DockConversationViews(props) {
  const compact = useContext(DockPresentation);
  return h('div', { className: 'metaontoos-chat-dock-transcript', hidden: compact },
    props.renderSlot('conversation.session', { view: 'chat' }));
}

const CONTENT_SLOTS = Object.freeze({ views: DockConversationViews });

/** Attach the non-conversation presentation through official layout/Slot APIs. */
export function registerConversationDock(ctx) {
  const state = createDockState();
  const useDockState = () => useSyncExternalStore(state.subscribe, state.getSnapshot, state.getSnapshot);

  function DockTrack({ width, viewportWidth, canShow, usePanelInfo }) {
    const { expanded, composerHeight, composerCardBottom, occludedHeight } = useDockState();
    const activePanel = usePanelInfo(value => value.activePanelId);
    const ref = useRef(null);
    const canvasRef = useRef(null);
    // The original rightbar reports its closure when shadowed. Reporting in the
    // new occupant's layout effect gives the current owner the final geometry.
    useLayoutEffect(() => {
      if (expanded) ctx.layout.openRightbar(canShow, !canShow);
      else ctx.layout.closeRightbar();
      return () => ctx.layout.closeRightbar();
    }, [expanded, canShow]);

    useLayoutEffect(() => {
      const node = ref.current;
      // In the pinned official Frame, the centre column immediately precedes
      // this public rightbar marker. Measure only: never move native content or
      // depend on the SDK's generated/private CSS class names.
      const main = node?.closest('[data-rightbar-col]')?.previousElementSibling;
      if (!node || !main) {
        state.update({ rect: null, mainRect: null, anchorRect: null });
        return undefined;
      }
      let disposed = false;
      let frame = null;
      const visualViewport = window.visualViewport;
      const measure = () => {
        if (disposed) return;
        const viewport = window.visualViewport;
        // A mobile keyboard can shrink only the visual viewport. Both modes
        // must keep the official composer within the area the user can see.
        const visibleRect = box => {
          const left = Math.max(box.left, viewport?.offsetLeft ?? 0);
          const top = Math.max(box.top, viewport?.offsetTop ?? 0);
          const right = Math.min(box.right, (viewport?.offsetLeft ?? 0) + (viewport?.width ?? window.innerWidth));
          const bottom = Math.min(box.bottom, (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight));
          return right > left && bottom > top
            ? { left, top, width: right - left, height: bottom - top } : null;
        };
        const rect = expanded ? visibleRect(node.getBoundingClientRect()) : null;
        const mainBox = main.getBoundingClientRect();
        const mainRect = visibleRect(mainBox);
        const occludedHeight = mainRect ? Math.max(0, Math.ceil(mainBox.bottom - mainRect.top - mainRect.height)) : 0;
        const bounds = canvasRef.current?.horizontalBounds();
        const left = Math.max(mainRect?.left ?? 0, bounds?.left ?? mainRect?.left ?? 0);
        const right = Math.min((mainRect?.left ?? 0) + (mainRect?.width ?? 0), bounds?.right ?? Infinity);
        const anchorRect = mainRect && right > left ? { ...mainRect, left, width: right - left } : mainRect;
        state.update({ rect, mainRect, anchorRect, occludedHeight, canvasBlocked: canvasRef.current?.inputBlocked() ?? false });
        canvasRef.current?.setClearance(canvasClearance(state.getSnapshot()));
      };
      const schedule = () => {
        if (disposed || frame !== null) return;
        frame = requestAnimationFrame(() => { frame = null; measure(); });
      };
      const canvas = observeComposerCanvas(main, schedule);
      canvasRef.current = canvas;
      measure();
      const observer = new ResizeObserver(schedule);
      observer.observe(node);
      observer.observe(main);
      window.addEventListener('resize', schedule);
      visualViewport?.addEventListener('resize', schedule);
      visualViewport?.addEventListener('scroll', schedule);
      return () => {
        disposed = true;
        canvas.dispose();
        if (canvasRef.current === canvas) canvasRef.current = null;
        observer.disconnect();
        window.removeEventListener('resize', schedule);
        visualViewport?.removeEventListener('resize', schedule);
        visualViewport?.removeEventListener('scroll', schedule);
        if (frame !== null) cancelAnimationFrame(frame);
        state.update({ rect: null, mainRect: null, anchorRect: null, canvasBlocked: false, occludedHeight: 0 });
      };
    }, [expanded, width, viewportWidth, canShow, activePanel]);

    useLayoutEffect(() => {
      canvasRef.current?.setClearance(canvasClearance(state.getSnapshot()));
    }, [expanded, composerHeight, composerCardBottom, occludedHeight]);

    return h('div', {
      ref,
      'data-metaontoos-chat-track': '',
      'aria-hidden': true,
      style: {
        position: 'absolute',
        top: 0, bottom: 0, right: 0, pointerEvents: 'none',
        width: expanded ? (canShow ? width : viewportWidth) : 0,
      },
    });
  }

  function SessionDock({ sessionId, useSession, useSessions, useWorkspaces, useSessionStatus, renderFactorySlot }) {
    const presentation = useDockState();
    const ref = useRef(null);
    const session = useSession(value => value);
    // Subscribe through the standard current-Session binding, independently of
    // the native rightbar's mounted signal (that view is intentionally shadowed).
    const summary = useSessions(value => sessionId === undefined ? undefined : value.byId[sessionId]);
    const workspaces = useWorkspaces(value => value);
    const pending = useSessionStatus(value => sessionId === undefined ? undefined : value.get(sessionId)?.pendingInteraction);
    useLayoutEffect(() => {
      if (pending && !state.getSnapshot().expanded) state.update({ expanded: true });
    }, [pending]);
    const expanded = presentation.expanded || Boolean(pending);
    const title = summary?.displayTitle ?? '当前会话';
    const workspaceReady = workspaces?.phase === 'ready';
    const hasWorkspace = Boolean(sessionId && workspaces?.items.some(item => item.sessionIds.includes(sessionId)));
    const goToConversation = () => ctx.layout.selectPanel(null);
    const missingSession = sessionId === undefined || session === undefined;
    const parentAvailabilityPending = session?.subagent?.address.mode === 'continuable'
      && session.subagent.parentAvailable === undefined;
    const settling = !missingSession && (session.openState === 'cold'
      || session.openState === 'loading' && summary?.blank !== true
      || parentAvailabilityPending);
    const position = expanded ? {
      left: presentation.rect?.left ?? 0,
      top: presentation.rect?.top ?? 0,
      width: presentation.rect?.width ?? 0,
      height: presentation.rect?.height ?? 0,
      visibility: presentation.rect ? 'visible' : 'hidden',
    } : compactPosition(presentation.mainRect, presentation.anchorRect, presentation.composerHeight, presentation.composerCardBottom);
    const obstructed = !expanded && presentation.canvasBlocked;
    if (obstructed) position.visibility = 'hidden';

    useLayoutEffect(() => {
      if (expanded) return undefined;
      const seat = ref.current?.querySelector('[data-composer-seat]');
      if (!seat) return undefined;
      const measure = () => {
        const seatBox = seat.getBoundingClientRect();
        const height = Math.ceil(seatBox.height);
        const cardBox = seat.querySelector('[data-composer-card]')?.getBoundingClientRect();
        const cardBottom = cardBox && cardBox.height > 0 ? Math.round(cardBox.bottom - seatBox.top) : height;
        if (height > 0) state.update({ composerHeight: height, composerCardBottom: cardBottom });
      };
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(seat);
      return () => observer.disconnect();
    }, [expanded, missingSession, workspaceReady, hasWorkspace, settling, sessionId]);

    let content;
    if (missingSession) {
      content = h('div', { className: 'metaontoos-chat-dock-empty' },
        h('p', null, '选择或新建一个对话，即可在处理模块时继续交流。'),
        h('div', { className: 'metaontoos-chat-dock-empty-actions' },
          h('button', { type: 'button', className: 'metaontoos-chat-dock-button', onClick: goToConversation }, '选择已有对话'),
          h('button', { type: 'button', className: 'metaontoos-chat-dock-button', onClick: goToConversation }, '前往新建对话')));
    } else if (!workspaceReady || !hasWorkspace) {
      content = h('div', { className: 'metaontoos-chat-dock-empty' },
        h('p', { role: 'status' }, workspaceReady ? '请先在官方对话页为当前会话选择工作目录。' : '正在恢复会话与工作目录…'),
        h('button', { type: 'button', className: 'metaontoos-chat-dock-button', onClick: goToConversation }, '前往对话配置'));
    } else {
      content = renderFactorySlot('conversation.content', {
        variant: 'embedded', phase: settling ? 'settling' : 'active', hero: false,
      }, { slots: CONTENT_SLOTS, fallback: h('p', { role: 'status' }, '正在载入官方对话…') });
    }

    return h(DockPresentation.Provider, { value: !expanded },
      h('section', {
        ref, className: 'metaontoos-chat-dock', 'data-testid': 'metaontoos-chat-dock',
        'aria-hidden': obstructed || undefined, inert: obstructed ? '' : undefined,
        'data-presentation': expanded ? 'expanded' : 'compact', 'aria-label': '对话工作区', style: position,
      },
      h('header', { className: 'metaontoos-chat-dock-header' },
        h('span', { className: 'metaontoos-chat-dock-title' }, '对话'),
        h('span', { className: 'metaontoos-chat-dock-session', title }, missingSession ? '未选择会话' : title),
        session?.running && h('span', { role: 'status' }, '进行中'),
        h('button', {
          type: 'button', className: 'metaontoos-chat-dock-button', disabled: Boolean(pending),
          'aria-expanded': expanded, title: pending ? '请先处理当前对话中的请求' : undefined,
          onClick: () => state.update({ expanded: !expanded }),
        }, expanded ? '收起对话' : '展开对话')),
      h('div', { className: 'metaontoos-chat-dock-body' }, content)));
  }

  function ExpandConversation() {
    if (!useContext(DockPresentation)) return null;
    return h('button', {
      type: 'button', className: 'metaontoos-chat-dock-expand',
      'aria-label': '展开对话', 'aria-expanded': false, title: '展开对话',
      onClick: () => state.update({ expanded: true }),
    }, h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
      h('rect', { x: 3, y: 4, width: 18, height: 16, rx: 3 }),
      h('path', { d: 'M15 4v16M7 9l3 3-3 3' })));
  }

  function OverlayRoot({ usePanelInfo, renderSlot }) {
    const activePanel = usePanelInfo(value => value.activePanelId);
    const presentation = useDockState();
    const inset = activePanel !== null ? canvasClearance(presentation) : 0;
    // A hidden second composer would steal the main Conversation's editor.
    // Synchronously unmount our Factory whenever the official main one returns.
    return h(React.Fragment, null,
      h('style', { 'data-metaontoos-conversation-dock-css': '' }, css),
      h('style', null, `:root{--metaontoos-composer-clearance:${inset}px;--metaontoos-panel-clearance:${inset}px}`),
      activePanel === null ? null : renderSlot(DOCK_SLOT, {}));
  }

  ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: 'metaontoos-conversation-dock', order: 10,
    children: { [DOCK_SLOT]: { kind: 'single', scope: 'session-maybe' } },
  }, OverlayRoot)));
  ctx.effect(() => ctx.slots.inject(DOCK_SLOT, () => ctx.slots.register({ name: DOCK_SLOT }, SessionDock)));
  ctx.effect(() => ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
    name: 'conversation.input.right', id: 'metaontoos-expand-conversation', order: 90,
  }, ExpandConversation)));
  ctx.effect(() => ctx.slots.inject('rightbar', () => {
    let shadow;
    const reconcile = () => {
      const nonConversation = ctx.layout.panelInfo.getSnapshot().activePanelId !== null;
      if (nonConversation && !shadow) shadow = ctx.slots.register({ name: 'rightbar', priority: -100 }, DockTrack);
      else if (!nonConversation && shadow) {
        const dispose = shadow;
        shadow = undefined;
        dispose();
      }
    };
    const unsubscribe = ctx.layout.panelInfo.subscribe(reconcile);
    reconcile();
    return () => { unsubscribe(); shadow?.(); };
  }));
}
