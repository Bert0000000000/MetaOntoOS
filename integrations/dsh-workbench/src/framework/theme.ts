import type { Context } from '@deepseek-ai/cordis';
import type { ThemeTokenOverrides } from '@deepseek-ai/dsh-client-ui-theme/client';
import themeStyles from './theme.css';
import nativeSelectStyles from '../../../../frontend/packages/workbench/src/ui/native-select.css';
import { installNativeSelectBoundary } from '../../../../frontend/packages/workbench/src/ui/native-select-boundary';

const modes = (light: string, dark: string) => ({ light, dark });
// The approved application-delivery prototype uses warm neutral paper surfaces
// with charcoal actions. Dark mode mirrors that hierarchy with warm ivory ink.
const accent = modes('#24231f', '#ece5d8');
const accentHover = modes('#11110f', '#faf4e9');
const accentSoft = modes('#efede8', 'rgba(236,229,216,.10)');
const onAccent = modes('#ffffff', '#1b1915');
const wash = modes('#f5f4ef', '#111110');
const shell = modes('#faf9f6', '#151412');
const surface = modes('#ffffff', '#1b1a18');
const card = modes('#efede8', '#26231f');
const border = modes('#e8e5de', '#322f29');

// Official theme layers compose with the selected palette and remove cleanly.
const overrides: ThemeTokenOverrides = {
  '--dsw-alias-bg-base': wash,
  '--dsw-alias-bg-layer-1': surface,
  '--dsw-alias-bg-layer-2': modes('#fdfcf9', '#201e1b'),
  '--dsw-alias-bg-layer-3': modes('#ffffff', '#292621'),
  '--dsw-alias-bg-module-platform': modes('#f5f4ef', '#111110'),
  '--dsw-alias-bg-overlay': modes('#ebe8e0', '#302d27'),
  '--dsw-alias-bg-skeleton': border,
  '--dsw-alias-bg-document-preview': card,
  '--dsw-alias-bg-multi-select': accentSoft,
  '--dsw-alias-label-primary': modes('#24231f', '#f4f1e9'),
  '--dsw-alias-label-secondary': modes('#56534c', '#d0cabd'),
  // Slightly deeper than the static mock so small tertiary labels clear 4.5:1 on paper.
  '--dsw-alias-label-tertiary': modes('#6e695f', '#a8a295'),
  '--dsw-alias-label-caption': modes('#6e695f', '#a8a295'),
  '--dsw-alias-label-dimmed': modes('#8f8a80', '#817b70'),
  '--dsw-alias-brand-primary': modes('#24231f', '#f4f1e9'),
  '--dsw-alias-border-l1': border,
  '--dsw-alias-border-l2': border,
  '--dsw-alias-border-l3': modes('#d8d4ca', '#4a463d'),
  '--dsw-alias-border-l4': modes('#a09a8f', '#716b60'),
  '--dsw-alias-interactive-bg-hover': modes('#24231f0a', '#f4f1e90a'),
  '--dsw-alias-interactive-bg-hover-solid': card,
  '--dsw-alias-turn-trigger-bg': card,
  '--dsw-alias-turn-trigger-bg-hover': modes('#e7e4dc', '#2d2923'),
  '--dsw-alias-button-floating-fill': surface,
  '--dsw-alias-button-floating-hover': modes('#efede8', '#2d2923'),
  '--dsw-alias-button-elevated-fill': surface,
  '--dsw-alias-button-primary-dimmed': modes('#d8d4ca', '#3a352d'),
  '--dsw-specific-sidebar-fill': shell,
  '--dsw-specific-sidebar-nav-item-active': accentSoft,
  '--dsw-specific-sidebar-nav-item-hover': card,
  '--dsw-specific-input-major': surface,
  '--dsw-specific-login-input': modes('#f2f0ea', '#23211e'),
  '--dsw-specific-menu': modes('#faf9f6f5', '#1c1b19f5'),
  '--dsw-specific-selector': card,
  '--dsw-specific-bubble': modes('#f2f0ea', '#26231f'),
  '--dsw-alias-menu-group-header-fill': modes('#faf9f6f5', '#1c1b19f5'),
  '--dsw-alias-button-primary-fill': accent,
  '--dsw-alias-button-primary-hover': accentHover,
  '--dsw-alias-button-info-fill': accent,
  '--dsw-alias-button-info-hover': accentHover,
  '--dsw-alias-label-primary-foreground': onAccent,
  '--dsw-alias-link': accent,
  '--dsw-alias-state-business-primary': accent,
  '--dsw-alias-state-business-tertiary': accentSoft,
  '--dsw-alias-interactive-bg-active': accentSoft,
  '--dsw-alias-button-ghost-active-fill': accentSoft,
  '--dsw-alias-button-ghost-active-hover': modes('#e7e4dc', '#342f29'),
  '--dsw-specific-sidebar-nav-item-active-accent': accentSoft,
  '--dsw-alias-interactive-bg-hover-accent': modes('#24231f0f', '#ece5d826'),
  '--dsw-alias-label-primary-bluish': modes('#56534c', '#d0cabd'),
  '--dsw-alias-label-deep-diving': modes('#56534c', '#d0cabd'),
  '--dsw-alias-label-deep-diving-shimmer': modes('#24231f66', '#ece5d866'),
  '--dsw-alias-onboarding-accent': accent,
  '--dsw-alias-state-success-primary': modes('#177550', '#7cc8a3'),
  '--dsw-alias-state-warn-primary': modes('#98560d', '#e6ae6d'),
  '--dsw-alias-state-warn-label': modes('#98560d', '#e6ae6d'),
  '--dsw-alias-state-error-primary': modes('#b83a42', '#f09aa1'),
};

const roles = ['canvas', 'shell', 'surface', 'surface-soft', 'hover', 'text', 'text-secondary', 'muted', 'dim', 'border', 'border-strong', 'accent', 'accent-hover', 'accent-soft', 'accent-line', 'on-accent', 'success', 'success-soft', 'warning', 'warning-soft', 'danger', 'danger-soft', 'mask'];
const frameSelector = '[data-metaontoos-main] iframe, [data-metaontoos-page] iframe, iframe[name="metaontoos:ontology-studio"]';

// Presentation adapter for owned legacy pages until they become React pages.
// Higher selector specificity also covers older immutable stylesheet snapshots.
const moduleStyles = `
:root[data-metaontoos-theme],:root[data-metaontoos-theme] body{--bg:var(--moo-color-canvas);--surface:var(--moo-color-surface);--surface-soft:var(--moo-color-surface-soft);--surface-hover:var(--moo-color-hover);--ink:var(--moo-color-text);--ink-soft:var(--moo-color-text-secondary);--muted:var(--moo-color-muted);--line:var(--moo-color-border);--line-strong:var(--moo-color-border-strong);--accent:var(--moo-color-accent);--accent-hover:var(--moo-color-accent-hover);--accent-soft:var(--moo-color-accent-soft);--accent-line:var(--moo-color-accent-line);--success:var(--moo-color-success);--success-soft:var(--moo-color-success-soft);--warning:var(--moo-color-warning);--warning-soft:var(--moo-color-warning-soft);--danger:var(--moo-color-danger);--danger-soft:var(--moo-color-danger-soft);--shadow-sm:0 2px 5px color-mix(in srgb,var(--moo-color-mask) 12%,transparent);--shadow-panel:0 12px 48px var(--moo-color-mask)}
:root[data-metaontoos-theme] body{color:var(--ink);background:var(--bg);accent-color:var(--accent)}
:root[data-metaontoos-theme] :is(.sidebar,.data-sidebar,.data-card,.data-stat,.demo-panel,.app-stat,.app-card,.app-panel,.app-design-nav,.app-design-inspector,.app-preview,.app-dialog-header,.app-review,.blueprint-inputs span,.blueprint-output,.app-api-operation,.creation-inbox-empty,.coverage-item,dialog){background:var(--surface);color:var(--ink)}
:root[data-metaontoos-theme] :is(.sidebar,.data-sidebar){background:var(--moo-color-shell)}
:root[data-metaontoos-theme] :is(input,select,textarea,.input,.select,.textarea,.button){background:var(--surface);color:var(--ink);border-color:var(--line-strong)}
:root[data-metaontoos-theme] :is(input,textarea)::placeholder{color:var(--moo-color-dim)}
:root[data-metaontoos-theme] :is(input,select,textarea):focus-visible{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
:root[data-metaontoos-theme] :is(button,a,summary,[tabindex]):focus-visible{outline-color:var(--accent)}
:root[data-metaontoos-theme] :is(.button:hover:not(:disabled),.button.quiet:hover:not(:disabled)){background:var(--surface-hover);border-color:var(--line-strong)}
:root[data-metaontoos-theme] .button.quiet{background:transparent;border-color:transparent}
:root[data-metaontoos-theme] :is(.button.primary,.blueprint-core,.creation-step.current>span,.skip-link){background:var(--accent);border-color:var(--accent);color:var(--moo-color-on-accent)}
:root[data-metaontoos-theme] .button.primary:hover:not(:disabled){background:var(--accent-hover);border-color:var(--accent-hover)}
:root[data-metaontoos-theme] .button.primary{box-shadow:0 2px 3px color-mix(in srgb,var(--accent) 12%,transparent)}
:root[data-metaontoos-theme] .blueprint-core{box-shadow:0 7px 20px color-mix(in srgb,var(--accent) 14%,transparent)}
:root[data-metaontoos-theme] :is(.button.danger,.button.danger:hover:not(:disabled)){color:var(--danger);border-color:color-mix(in srgb,var(--danger) 28%,var(--surface))}
:root[data-metaontoos-theme] :is(.input:disabled,.select:disabled,.textarea:disabled,.input[readonly],.textarea[readonly],.drawer-footer,.data-table th,.compact-table th,.entity-table th,.review-panel,.app-design-canvas,.creation-body,.creation-step,.creation-semantic-row,.app-api-code,.chip,.mini-count,.tab-count){background:var(--surface-soft);color:var(--muted);border-color:var(--line)}
:root[data-metaontoos-theme] .entity-count-strip{background:var(--surface-soft);border-color:var(--line)}
:root[data-metaontoos-theme] .entity-count-number{color:var(--ink)}
:root[data-metaontoos-theme] :is(.data-table td,.toast,.coverage-item,.status-controls,.lineage-summary,.lineage-relation-list>li,.binding-field-row,.flow-step){border-color:var(--line)}
:root[data-metaontoos-theme] :is(.hierarchy-hint,.object-hierarchy-path,.object-child-count,.object-meta .mono,.empty-icon,.kbd,.stat-icon,.stat-card>svg,.search-field svg,.source-item>svg,.context-link svg){color:var(--muted)}
:root[data-metaontoos-theme] .progress-track{background:var(--surface-soft)}
:root[data-metaontoos-theme] :is(.data-table tbody tr:hover,.compact-table tbody tr:hover,.entity-table tbody tr:hover td){background:var(--surface-hover)}
:root[data-metaontoos-theme] :is(.embed-notice,.module-button.active,.object-item.active,.object-tree-row>.object-item.active,.creation-step.current,.creation-step.visited>span,.creation-inbox-tabs [aria-current=page],.object-draft-inbox,.definition-chip,.object-lifecycle>.badge,.name-symbol,.metric-preview,.version-card.current,.model-version-card.current,.draft-notice,.status-notice,.nl-panel,.comparison-card .changed,.flow-step.selected,.app-component){background:var(--accent-soft);border-color:var(--accent-line);color:var(--accent)}
:root[data-metaontoos-theme] .app-hero{background:linear-gradient(110deg,var(--accent-soft),var(--surface) 73%)}
:root[data-metaontoos-theme] :is(.blueprint-core small){color:var(--moo-color-on-accent);opacity:.8}
:root[data-metaontoos-theme] :is(.blueprint-line,.app-bars div){background:var(--accent-line)}
:root[data-metaontoos-theme] :is(.object-tree-toggle,.object-tree-leaf,.object-item-icon,.hierarchy-tag){background:var(--surface-soft);border-color:var(--line-strong);color:var(--muted)}
:root[data-metaontoos-theme] :is(.object-tree-row[aria-selected=true]>.object-tree-leaf,.object-tree-row[aria-selected=true]>.object-tree-toggle,.object-tree-row.ancestor-of-selection .object-tree-toggle,.object-item.active .object-item-icon,.object-item.active .hierarchy-tag,.hierarchy-tag.child){background:var(--accent-soft);border-color:var(--accent-line);color:var(--accent)}
:root[data-metaontoos-theme] .object-tree-leaf::after{background:var(--surface);border-color:var(--muted)}
:root[data-metaontoos-theme] .object-tree-row[aria-selected=true]>.object-tree-leaf::after{background:var(--accent-soft);border-color:var(--accent)}
:root[data-metaontoos-theme] :is(.object-item.active .mini-count,.flow-step .mini-count){background:var(--accent-soft);border-color:var(--accent-line);color:var(--accent)}
:root[data-metaontoos-theme] :is(.object-tree-toggle:hover:not(:disabled),.chip-button:hover,button.flow-step:hover){background:var(--accent-soft);border-color:var(--accent-line);color:var(--accent)}
:root[data-metaontoos-theme] :is(.tree-guide,.tree-child-stem){color:var(--line-strong)}
:root[data-metaontoos-theme] :is(.tree-guide.on-selected-path,.tree-child-stem.on-selected-path){color:var(--accent)}
:root[data-metaontoos-theme] :is(.sidebar-mini-graph,.flow-canvas){background:var(--surface-soft);border-color:var(--line)}
:root[data-metaontoos-theme] :is(.lineage-full,.ontology-graph){background-color:var(--surface-soft);background-image:radial-gradient(var(--line-strong) .8px,transparent .8px)}
:root[data-metaontoos-theme] :is(.lineage-node rect,.graph-node rect){fill:var(--surface);stroke:var(--line-strong)}
:root[data-metaontoos-theme] :is(.lineage-node text,.graph-node-title){fill:var(--ink-soft)}
:root[data-metaontoos-theme] :is(.lineage-node-subtitle,.lineage-node-count,.graph-node-subtitle,.graph-edge-label,.lineage-edge-label){fill:var(--muted)}
:root[data-metaontoos-theme] :is(.lineage-node.current rect,.graph-node.selected rect){fill:var(--accent-soft);stroke:var(--accent)}
:root[data-metaontoos-theme] :is(.lineage-node.current text,.graph-node.selected .graph-node-title,.graph-node-icon){fill:var(--accent)}
:root[data-metaontoos-theme] :is(.lineage-node.upstream rect,.lineage-node.downstream rect){fill:var(--surface-soft);stroke:var(--line-strong)}
:root[data-metaontoos-theme] :is(.lineage-node.both rect){fill:var(--accent-soft);stroke:var(--accent-line)}
:root[data-metaontoos-theme] :is(.lineage-node:hover rect,.graph-node:hover rect,.graph-node:focus-visible rect){fill:var(--accent-soft);stroke:var(--accent)}
:root[data-metaontoos-theme] :is(.lineage-edge,.graph-edge){stroke:var(--line-strong)}
:root[data-metaontoos-theme] .graph-edge.selected{stroke:var(--accent)}
:root[data-metaontoos-theme] .graph-edge-label rect{fill:var(--surface-soft)}
:root[data-metaontoos-theme] :is(.sidebar-mini-graph marker path,.lineage-full marker path){fill:var(--muted)}
:root[data-metaontoos-theme] :is(.graph-legend i,.lineage-legend i){background:var(--surface);border-color:var(--line-strong)}
:root[data-metaontoos-theme] :is(.graph-legend i.selected,.lineage-legend .current i,.lineage-legend i.current){background:var(--accent-soft);border-color:var(--accent)}
:root[data-metaontoos-theme] :is(.badge.neutral,.module-number,.sidebar-heading span:last-child,.flow-arrow,.binding-field-row>span){color:var(--muted)}
:root[data-metaontoos-theme] .badge.neutral{background:var(--surface-soft);border-color:var(--line)}
:root[data-metaontoos-theme] :is(.badge.published,.adopted-value,.check-summary,.alert.success,.app-api-method){color:var(--success);background:var(--success-soft);border-color:color-mix(in srgb,var(--success) 25%,var(--surface))}
:root[data-metaontoos-theme] :is(.badge.draft,.app-api-method.post){color:var(--accent);background:var(--accent-soft);border-color:var(--accent-line)}
:root[data-metaontoos-theme] :is(.badge.warning,.reference-warning,.pending-choice,.conflict-mark,.check-item.warning,.check-summary.warning,.alert.warning,.app-notice.warning,.hint.warning){color:var(--warning);background:var(--warning-soft);border-color:color-mix(in srgb,var(--warning) 25%,var(--surface))}
:root[data-metaontoos-theme] :is(.badge.danger,.check-item.error,.alert.error,.app-notice.danger,.hint.danger,#feedback.error,#dialog-error,.input[aria-invalid=true],.select[aria-invalid=true],.textarea[aria-invalid=true]){color:var(--danger);background:var(--danger-soft);border-color:color-mix(in srgb,var(--danger) 25%,var(--surface))}
:root[data-metaontoos-theme] dialog::backdrop,:root[data-metaontoos-theme] .confirm-dialog::backdrop,:root[data-metaontoos-theme] .app-dialog::backdrop{background:var(--moo-color-mask)}
`;

export function registerPlatformTheme(ctx: Context) {
  ctx.effect(() => ctx.theme.overrideTokens('@metaontoos/platform-frontend', overrides));
  ctx.effect(() => {
    const stopNativeSelectBoundary = installNativeSelectBoundary(document);
    const style = document.createElement('style');
    style.dataset.metaontoosPlatformTheme = '';
    style.textContent = `${themeStyles}\n${nativeSelectStyles}`;
    document.head.appendChild(style);
    const frames = new Map<HTMLIFrameElement, { load: () => void; disposeDocument?: () => void; doc?: Document; style?: HTMLStyleElement; kind?: 'studio' | 'orbit' | 'page' }>();
    let pending = 0;
    const schedule = () => { if (!pending) pending = requestAnimationFrame(sync); };
    const bind = (frame: HTMLIFrameElement) => {
      const record = frames.get(frame)!;
      let doc: Document | null;
      try {
        doc = frame.contentDocument;
        if (!doc?.head) return;
        // The owned home uses srcdoc (about:srcdoc), whose location does not
        // have a /metaontoos path. Its document is still same-origin accessible.
        const orbit = frame.name === 'metaontoos:platform-home-orbit' && frame.hasAttribute('srcdoc');
        // The formal ontology studio is another srcdoc workbench: it opts in with
        // a stable name and consumes the same --moo-color-* roles in its own CSS.
        const studio = frame.name === 'metaontoos:ontology-studio' && frame.hasAttribute('srcdoc');
        if (!orbit && !studio && (doc.location.origin !== location.origin || !doc.location.pathname.startsWith('/metaontoos/'))) return;
      }
      catch { return; }
      if (record.doc === doc) return;
      record.disposeDocument?.();
      const root = doc.documentElement;
      const previous = root.getAttribute('data-metaontoos-theme');
      const frameStyle = doc.createElement('style');
      frameStyle.dataset.metaontoosPlatformTheme = '';
      doc.head.appendChild(frameStyle);
      record.doc = doc;
      record.style = frameStyle;
      record.kind = frame.name === 'metaontoos:ontology-studio' ? 'studio' : frame.name === 'metaontoos:platform-home-orbit' ? 'orbit' : 'page';
      const stopFrameSelectBoundary = installNativeSelectBoundary(doc);
      record.disposeDocument = () => {
        stopFrameSelectBoundary();
        frameStyle.remove();
        if (previous === null) root.removeAttribute('data-metaontoos-theme');
        else root.setAttribute('data-metaontoos-theme', previous);
      };
    };
    function sync() {
      pending = 0;
      const nodes = new Set(document.querySelectorAll<HTMLIFrameElement>(frameSelector));
      for (const [frame, record] of frames) {
        if (!nodes.has(frame)) { frame.removeEventListener('load', record.load); record.disposeDocument?.(); frames.delete(frame); }
      }
      for (const frame of nodes) {
        if (!frames.has(frame)) {
          const load = () => { bind(frame); schedule(); };
          frames.set(frame, { load });
          frame.addEventListener('load', load);
        }
        bind(frame);
      }
      const parent = getComputedStyle(document.body);
      const scheme = ctx.theme.getTheme().active.colorScheme;
      const values = roles.map(role => `--moo-color-${role}:${parent.getPropertyValue(`--moo-color-${role}`).trim()};`).join('');
      const css = `:root[data-metaontoos-theme]{color-scheme:${scheme};${values}}`;
      for (const record of frames.values()) {
        if (!record.doc || !record.style) continue;
        record.doc.documentElement.setAttribute('data-metaontoos-theme', scheme);
        // The owned graph already styles its material, controls and drawer.
        // Generic legacy-page rules otherwise overwrite its footer and inputs.
        // The formal studio likewise carries its own complete tokenized stylesheet;
        // injecting legacy module rules there would restyle its v4 controls.
        const frameCss = record.kind === 'studio'
          ? `${css}\n:root[data-metaontoos-theme]{--metaontoos-platform-theme:1}`
          : record.kind === 'orbit' || record.doc.documentElement.dataset.metaontoosPlatformOrbit === 'true'
            ? css
            : `${css}\n${moduleStyles}\n${nativeSelectStyles}`;
        if (record.style.textContent !== frameCss) record.style.textContent = frameCss;
      }
    }
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    // dsh's public presenter applies the resolved palette to body attributes/styles.
    const paletteObserver = new MutationObserver(schedule);
    paletteObserver.observe(document.body, { attributes: true, attributeFilter: ['style', 'data-ds-dark-theme'] });
    const stopTheme = ctx.on('theme/change', schedule);
    schedule();
    return () => {
      observer.disconnect(); paletteObserver.disconnect(); stopTheme(); stopNativeSelectBoundary();
      if (pending) cancelAnimationFrame(pending);
      for (const [frame, record] of frames) { frame.removeEventListener('load', record.load); record.disposeDocument?.(); }
      style.remove();
    };
  });
}
