import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import type { OrbitModel, OrbitObject } from '../ontology-orbit-model.ts';
import {
  ONTOLOGY_GRAPH_COMPACT_LAYOUT,
  ONTOLOGY_GRAPH_WIDE_LAYOUT,
  fitOntologyGraphView,
  formatOntologyLifecycle,
  layoutOntologyGraph,
  ontologyGraphIncidents,
  ontologyGraphStats,
  panOntologyGraphView,
  zoomOntologyGraphView,
} from './ontology-graph-model.ts';
import type { OntologyGraphView } from './ontology-graph-model.ts';
import { useOntologyGraph } from './use-ontology-graph.ts';

export interface OntologyGraphHomeProps {
  onOpenCenter: (id: string) => void;
}

function GraphNetworkIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M4.1 5.1 11.9 3M4.4 10.8 11.6 6.1M5.1 11.4l5.8 1.7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="3" cy="5.4" r="1.9" fill="currentColor" />
      <circle cx="12.9" cy="2.5" r="1.7" fill="currentColor" />
      <circle cx="12.8" cy="5.9" r="1.6" fill="currentColor" />
      <circle cx="4.1" cy="11.2" r="1.8" fill="currentColor" />
      <circle cx="12.2" cy="13.2" r="1.8" fill="currentColor" />
    </svg>
  );
}

function ArrowRightIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M2.8 8h10M9 4.2 12.8 8 9 11.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="m3.5 3.5 9 9m0-9-9 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function MinusIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function ResetIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3.2 6.1A5.1 5.1 0 1 1 3 9.5M3.2 2.7v3.5h3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function EmptyGraphIcon() {
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <rect x="3" y="3" width="34" height="34" rx="11" fill="currentColor" opacity=".07" />
      <circle cx="13" cy="14" r="3" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="28" cy="13" r="3" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="20" cy="27" r="3" stroke="currentColor" strokeWidth="1.5" />
      <path d="M15.7 15.5 17.3 24M25.5 15.6l-3.2 8.1M16 14h9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="2.2 2.8" />
    </svg>
  );
}

function ErrorGraphIcon() {
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <rect x="3" y="3" width="34" height="34" rx="11" fill="currentColor" opacity=".07" />
      <circle cx="20" cy="20" r="10.5" stroke="currentColor" strokeWidth="1.6" />
      <path d="M20 14.2v6.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="20" cy="25.1" r="1.15" fill="currentColor" />
    </svg>
  );
}

function formatSyncTime(timestamp: number): string {
  const date = new Date(timestamp);
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map(value => String(value).padStart(2, '0'))
    .join(':');
}

function nodeGlyph(name: string): string {
  return Array.from(name.trim())[0] ?? '?';
}

export function OntologyGraphHome({ onOpenCenter }: OntologyGraphHomeProps) {
  const { model, refreshing, updatedAt, reload } = useOntologyGraph();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const stats = useMemo(() => ontologyGraphStats(model), [model]);
  const readyWithGraph = model.status === 'ready' && model.objects.length > 0;
  const loading = model.status === 'loading';
  const unavailable = model.status === 'unavailable';

  useEffect(() => {
    if (selectedId && !model.objects.some(object => object.id === selectedId)) setSelectedId(null);
  }, [model.objects, selectedId]);

  const handleSelect = useCallback((id: string | null) => setSelectedId(id), []);
  const syncLabel = refreshing ? '正在同步已发布模型…' : updatedAt !== null ? `已同步 · ${formatSyncTime(updatedAt)}` : '';
  const showSync = model.status !== 'unavailable' && (refreshing || updatedAt !== null);

  return (
    <section
      className="moo-ontology-graph"
      data-testid="ontology-graph-home"
      data-metaontoos-main="HOME"
      data-source={model.source}
      data-status={model.status}
      aria-labelledby="moo-ontology-graph-title"
    >
      <div className="moo-ontology-graph__heading">
        <div className="moo-ontology-graph__heading-copy">
          <div className="moo-ontology-graph__eyebrow">
            <GraphNetworkIcon />
            <span>本体 · 已发布模型</span>
          </div>
          <h1 id="moo-ontology-graph-title">本体图谱</h1>
          <p>在对象类型与关系之间探索业务语义。拖拽平移、滚轮缩放，点击节点查看详情。</p>
        </div>
        <div className="moo-ontology-graph__actions">
          {showSync && (
            <span className={`moo-ontology-graph__sync${refreshing ? ' is-refreshing' : ''}`} data-testid="ontology-graph-sync" role="status">
              <span className="moo-ontology-graph__sync-dot" aria-hidden="true" />
              <span>{syncLabel}</span>
            </span>
          )}
          {model.status === 'ready' && (
            <dl className="moo-ontology-graph__stats" data-testid="ontology-graph-stats" aria-label="当前已发布模型统计">
              <div><dt>对象类型</dt><dd data-testid="ontology-graph-object-count">{stats.objects}</dd></div>
              <div><dt>关系</dt><dd data-testid="ontology-graph-relation-count">{stats.relations}</dd></div>
              <div><dt>属性</dt><dd data-testid="ontology-graph-property-count">{stats.properties}</dd></div>
            </dl>
          )}
          <button
            type="button"
            className="moo-home__button moo-home__button--primary moo-ontology-graph__open-center"
            data-testid="ontology-graph-open-center"
            onClick={() => onOpenCenter('ONTO')}
          >
            <span>进入本体中心</span>
            <ArrowRightIcon />
          </button>
        </div>
      </div>

      <div className="moo-ontology-graph__body">
        {loading && (
          <div className="moo-ontology-graph__state" data-testid="ontology-graph-loading" role="status" aria-live="polite">
            <span className="moo-ontology-graph__spinner" aria-hidden="true" />
            <h2>正在加载本体图谱</h2>
            <p>{model.message || '正在读取已发布的对象类型与关系…'}</p>
          </div>
        )}

        {unavailable && (
          <div className="moo-ontology-graph__state moo-ontology-graph__state--error" data-testid="ontology-graph-error" role="alert">
            <span className="moo-ontology-graph__state-icon" aria-hidden="true"><ErrorGraphIcon /></span>
            <h2>本体图谱加载失败</h2>
            <p>{model.message || '已发布对象类型总览暂不可用，请稍后重试。'}</p>
            <button type="button" className="moo-home__button moo-home__button--secondary moo-ontology-graph__state-action" data-testid="ontology-graph-reload" onClick={reload}>
              重新加载
            </button>
          </div>
        )}

        {model.status === 'ready' && model.objects.length === 0 && (
          <div className="moo-ontology-graph__state" data-testid="ontology-graph-empty">
            <span className="moo-ontology-graph__state-icon" aria-hidden="true"><EmptyGraphIcon /></span>
            <h2>图谱暂无内容</h2>
            <p>{model.message || '尚无已发布对象类型，请在本体中心创建并发布后返回首页。'}</p>
            <button type="button" className="moo-home__button moo-home__button--secondary moo-ontology-graph__state-action" data-testid="ontology-graph-reload" onClick={reload}>
              重新加载
            </button>
          </div>
        )}

        {readyWithGraph && (
          <OntologyGraphCanvas model={model} selectedId={selectedId} onSelect={handleSelect} />
        )}
      </div>
    </section>
  );
}

interface CanvasProps {
  model: OrbitModel;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}

function OntologyGraphCanvas({ model, selectedId, onSelect }: CanvasProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ pointerId: number; lastX: number; lastY: number } | null>(null);
  const interactedRef = useRef(false);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<OntologyGraphView | null>(null);
  const [dragging, setDragging] = useState(false);
  const componentId = useId();
  const idSuffix = componentId.replace(/[^a-zA-Z0-9_-]/g, '');
  const markerId = `moo-graph-arrow-${idSuffix}`;
  const hintId = `moo-graph-hint-${idSuffix}`;
  const compact = viewport.width > 0 && viewport.width < 560;
  const layout = useMemo(
    () => layoutOntologyGraph(model.objects, model.relations, compact ? ONTOLOGY_GRAPH_COMPACT_LAYOUT : ONTOLOGY_GRAPH_WIDE_LAYOUT),
    [model.objects, model.relations, compact],
  );

  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      const width = Math.round(rect.width);
      const height = Math.round(rect.height);
      setViewport(previous => (previous.width === width && previous.height === height ? previous : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  useEffect(() => {
    if (viewport.width <= 0 || viewport.height <= 0) return;
    const fitted = fitOntologyGraphView(layout.width, layout.height, viewport.width, viewport.height, compact ? 14 : 26);
    setView(previous => (interactedRef.current && previous ? previous : fitted));
  }, [layout.width, layout.height, viewport.width, viewport.height, compact]);

  const zoomBy = useCallback((factor: number) => {
    const element = viewportRef.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    interactedRef.current = true;
    setView(previous => (previous ? zoomOntologyGraphView(previous, factor, rect.width / 2, rect.height / 2) : previous));
  }, []);

  const resetView = useCallback(() => {
    const element = viewportRef.current;
    const rect = element?.getBoundingClientRect();
    // Measure exactly like ResizeObserver above: reset must reproduce the same
    // fitted view that the graph starts with, not a sub-pixel variant of it.
    const width = Math.round(rect?.width || viewport.width);
    const height = Math.round(rect?.height || viewport.height);
    dragRef.current = null;
    setDragging(false);
    interactedRef.current = false;
    setView(fitOntologyGraphView(layout.width, layout.height, width, height, compact ? 14 : 26));
  }, [compact, layout.width, layout.height, viewport.width, viewport.height]);

  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * rect.height : event.deltaY;
      if (!Number.isFinite(delta) || delta === 0) return;
      const factor = Math.exp(-delta * 0.0015);
      interactedRef.current = true;
      setView(previous => (previous ? zoomOntologyGraphView(previous, factor, event.clientX - rect.left, event.clientY - rect.top) : previous));
    };
    element.addEventListener('wheel', handleWheel, { passive: false });
    return () => element.removeEventListener('wheel', handleWheel);
  }, []);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as Element | null;
    if (target && typeof target.closest === 'function' && target.closest('.moo-graph-node')) return;
    event.preventDefault();
    dragRef.current = { pointerId: event.pointerId, lastX: event.clientX, lastY: event.clientY };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Pointer capture is best effort. */ }
    setDragging(true);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - drag.lastX;
    const deltaY = event.clientY - drag.lastY;
    if (deltaX === 0 && deltaY === 0) return;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    interactedRef.current = true;
    setView(previous => (previous ? panOntologyGraphView(previous, deltaX, deltaY) : previous));
  };

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    } catch { /* The browser may already have released capture. */ }
  };

  const handleViewportKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      zoomBy(1.18);
    } else if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      zoomBy(1 / 1.18);
    } else if (event.key === '0') {
      event.preventDefault();
      resetView();
    } else if (event.key.startsWith('Arrow')) {
      event.preventDefault();
      const step = event.shiftKey ? 90 : 32;
      const deltaX = event.key === 'ArrowLeft' ? step : event.key === 'ArrowRight' ? -step : 0;
      const deltaY = event.key === 'ArrowUp' ? step : event.key === 'ArrowDown' ? -step : 0;
      interactedRef.current = true;
      setView(previous => (previous ? panOntologyGraphView(previous, deltaX, deltaY) : previous));
    }
  };

  const selected = useMemo(
    () => model.objects.find(object => object.id === selectedId) ?? null,
    [model.objects, selectedId],
  );
  const incidents = useMemo(() => (selected ? ontologyGraphIncidents(model, selected.id) : []), [model, selected]);
  const connectedIds = useMemo(() => {
    const ids = new Set<string>();
    if (!selected) return ids;
    ids.add(selected.id);
    for (const incident of incidents) ids.add(incident.other.id);
    return ids;
  }, [incidents, selected]);

  const closeDetail = useCallback(() => {
    const returnId = selectedId;
    onSelect(null);
    if (!returnId) return;
    window.requestAnimationFrame(() => {
      const buttons = workspaceRef.current?.querySelectorAll<HTMLButtonElement>('.moo-graph-node');
      if (!buttons) return;
      Array.from(buttons).find(button => button.dataset.nodeId === returnId)?.focus();
    });
  }, [onSelect, selectedId]);

  useEffect(() => {
    if (!selected) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      closeDetail();
    };
    window.addEventListener('keydown', handleEscape, true);
    return () => window.removeEventListener('keydown', handleEscape, true);
  }, [closeDetail, selected]);

  const parentObject: OrbitObject | undefined = selected?.parentId
    ? model.objects.find(object => object.id === selected.parentId)
    : undefined;
  const lifecycleLabels = selected ? selected.lifecycle.map(formatOntologyLifecycle).filter(Boolean) : [];
  const showAllLabels = model.relations.length <= 8;
  const worldStyle: CSSProperties | undefined = view
    ? { width: layout.width, height: layout.height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }
    : undefined;

  return (
    <div className="moo-graph__workspace" ref={workspaceRef} data-testid="ontology-graph-workspace" data-layout={compact ? 'compact' : 'wide'}>
      <div className="moo-graph__stage" data-metaontoos-composer-bounds="">
        <div
          ref={viewportRef}
          className={`moo-graph__viewport${dragging ? ' is-panning' : ''}`}
          data-testid="ontology-graph-viewport"
          data-scale={view ? view.scale.toFixed(4) : undefined}
          data-view-x={view ? view.x.toFixed(2) : undefined}
          data-view-y={view ? view.y.toFixed(2) : undefined}
          data-panning={dragging ? 'true' : 'false'}
          role="region"
          aria-label="本体图谱画布"
          aria-describedby={hintId}
          tabIndex={0}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onLostPointerCapture={finishDrag}
          onKeyDown={handleViewportKeyDown}
        >
          {view && (
            <div className="moo-graph__world" data-testid="ontology-graph-world" style={worldStyle}>
              <svg
                className="moo-graph__edges"
                width={layout.width}
                height={layout.height}
                viewBox={`0 0 ${layout.width} ${layout.height}`}
                aria-hidden="true"
                focusable="false"
              >
                <defs>
                  <marker id={`${markerId}-normal`} markerWidth="8" markerHeight="8" refX="7.2" refY="4" orient="auto" markerUnits="userSpaceOnUse" viewBox="0 0 8 8">
                    <path className="moo-graph__arrow moo-graph__arrow--normal" d="M 0 0.8 L 7.2 4 L 0 7.2 Z" />
                  </marker>
                  <marker id={`${markerId}-active`} markerWidth="8" markerHeight="8" refX="7.2" refY="4" orient="auto" markerUnits="userSpaceOnUse" viewBox="0 0 8 8">
                    <path className="moo-graph__arrow moo-graph__arrow--active" d="M 0 0.8 L 7.2 4 L 0 7.2 Z" />
                  </marker>
                </defs>
                {layout.edges.map(edge => {
                  const connected = selected !== null && (edge.relation.a === selected.id || edge.relation.b === selected.id);
                  const dimmed = selected !== null && !connected;
                  const showLabel = edge.label && (showAllLabels || connected);
                  return (
                    <g key={edge.index}>
                      <path
                        d={edge.path}
                        className={`moo-graph__edge${connected ? ' is-active' : ''}${dimmed ? ' is-dimmed' : ''}`}
                        data-testid="ontology-graph-edge"
                        data-relation-index={edge.index}
                        data-from={edge.relation.a}
                        data-to={edge.relation.b}
                        markerEnd={`url(#${markerId}-${connected ? 'active' : 'normal'})`}
                      >
                        <title>{`${model.objects.find(object => object.id === edge.relation.a)?.name ?? edge.relation.a} → ${model.objects.find(object => object.id === edge.relation.b)?.name ?? edge.relation.b}：${edge.relation.name}`}</title>
                      </path>
                      {showLabel && edge.label && (
                        <g
                          className={`moo-graph__edge-label${connected ? ' is-active' : ''}${dimmed ? ' is-dimmed' : ''}`}
                          data-testid="ontology-graph-edge-label"
                          transform={`translate(${edge.label.x} ${edge.label.y})`}
                        >
                          <rect x={-edge.label.width / 2} y={-11} width={edge.label.width} height={22} rx={6} />
                          <text textAnchor="middle" dominantBaseline="central">{edge.label.text}</text>
                        </g>
                      )}
                    </g>
                  );
                })}
              </svg>
              {layout.nodes.map(node => {
                const isSelected = node.id === selected?.id;
                const dimmed = selected !== null && !connectedIds.has(node.id);
                return (
                  <button
                    key={node.id}
                    type="button"
                    className={`moo-graph-node${isSelected ? ' is-selected' : ''}${dimmed ? ' is-dimmed' : ''}`}
                    style={{ left: node.x - node.width / 2, top: node.y - node.height / 2, width: node.width, height: node.height }}
                    data-testid={`ontology-graph-node-${node.id}`}
                    data-node-id={node.id}
                    data-selected={isSelected ? 'true' : 'false'}
                    aria-pressed={isSelected}
                    aria-label={`${node.object.name}（${node.object.key}），${node.degree} 条关系`}
                    onClick={() => onSelect(node.id)}
                  >
                    <span className="moo-graph-node__glyph" aria-hidden="true">{nodeGlyph(node.object.name)}</span>
                    <span className="moo-graph-node__body">
                      <span className="moo-graph-node__name">{node.object.name}</span>
                      <span className="moo-graph-node__key">{node.object.key}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="moo-graph__hint" id={hintId}>拖拽平移 · 滚轮缩放 · 点击节点查看详情</div>

        <div className="moo-graph__controls" role="group" aria-label="图谱视图控制">
          <button type="button" className="moo-graph__control" data-graph-control="zoom-out" aria-label="缩小图谱" title="缩小图谱" onClick={() => zoomBy(1 / 1.2)} disabled={!view}>
            <MinusIcon />
          </button>
          <span className="moo-graph__zoom" data-testid="ontology-graph-zoom" aria-hidden="true">{Math.round((view?.scale ?? 1) * 100)}%</span>
          <button type="button" className="moo-graph__control" data-graph-control="zoom-in" aria-label="放大图谱" title="放大图谱" onClick={() => zoomBy(1.2)} disabled={!view}>
            <PlusIcon />
          </button>
          <span className="moo-graph__controls-divider" aria-hidden="true" />
          <button type="button" className="moo-graph__control moo-graph__control--reset" data-graph-control="reset" aria-label="重置视图" title="重置视图" onClick={resetView} disabled={!view}>
            <ResetIcon />
            <span>重置视图</span>
          </button>
        </div>
      </div>

      {selected && (
        <aside className="moo-graph__detail" data-testid="ontology-graph-detail" aria-label={`${selected.name} 对象类型详情`}>
          <div className="moo-graph__detail-head">
            <div className="moo-graph__detail-title">
              <p className="moo-graph__detail-eyebrow">对象类型</p>
              <h2 data-testid="ontology-graph-detail-name">{selected.name}</h2>
              <p className="moo-graph__detail-key" data-testid="ontology-graph-detail-key">{selected.key}</p>
            </div>
            <button type="button" className="moo-graph__detail-close" data-testid="ontology-graph-detail-close" aria-label="关闭详情" title="关闭详情" onClick={closeDetail}>
              <CloseIcon />
            </button>
          </div>
          <div className="moo-graph__detail-body">
            <section className="moo-graph__section" aria-label="基本信息">
              <div className="moo-graph__section-head">
                <h3>基本信息</h3>
                <span className="moo-graph__status-badge" data-testid="ontology-graph-detail-status">
                  <span className="moo-graph__status-dot" aria-hidden="true" />
                  {lifecycleLabels.length ? lifecycleLabels.join(' / ') : '未标注'}
                </span>
              </div>
              <dl className="moo-graph__facts">
                <div><dt>名称</dt><dd>{selected.name}</dd></div>
                <div><dt>标识</dt><dd><code>{selected.key}</code></dd></div>
                <div>
                  <dt>父类型</dt>
                  <dd>
                    {parentObject ? (
                      <button type="button" className="moo-graph__parent-link" data-testid="ontology-graph-detail-parent" onClick={() => onSelect(parentObject.id)}>
                        {parentObject.name}
                      </button>
                    ) : '无父类型'}
                  </dd>
                </div>
                <div>
                  <dt>生命周期</dt>
                  <dd>
                    {lifecycleLabels.length ? (
                      <span className="moo-graph__chips">
                        {lifecycleLabels.map((label, index) => (
                          <span className="moo-graph__chip" key={`${label}-${index}`}>
                            <span className="moo-graph__chip-dot" aria-hidden="true" />
                            {label}
                          </span>
                        ))}
                      </span>
                    ) : '未标注'}
                  </dd>
                </div>
                {selected.description && (
                  <div><dt>说明</dt><dd>{selected.description}</dd></div>
                )}
              </dl>
            </section>

            <section className="moo-graph__section" aria-label="属性">
              <div className="moo-graph__section-head">
                <h3>属性</h3>
                <span className="moo-graph__count" data-testid="ontology-graph-detail-property-count">{selected.properties.length}</span>
              </div>
              {selected.properties.length > 0 ? (
                <ul className="moo-graph__properties" data-testid="ontology-graph-detail-properties">
                  {selected.properties.map((property, index) => (
                    <li className="moo-graph__property" key={`${property.id || property.key}-${index}`} data-property-key={property.key}>
                      <div className="moo-graph__property-head">
                        <span className="moo-graph__property-name">{property.name}</span>
                        {property.identifier && <span className="moo-graph__tag moo-graph__tag--accent">标识属性</span>}
                        {property.required && <span className="moo-graph__tag">必填</span>}
                        <span className="moo-graph__property-type">{property.type}</span>
                      </div>
                      <code className="moo-graph__property-key">{property.key}</code>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="moo-graph__muted">该对象类型暂无已发布属性。</p>
              )}
            </section>

            <section className="moo-graph__section" aria-label="关系">
              <div className="moo-graph__section-head">
                <h3>关系</h3>
                <span className="moo-graph__count" data-testid="ontology-graph-detail-relation-count">{incidents.length}</span>
              </div>
              {incidents.length > 0 ? (
                <ul className="moo-graph__relations" data-testid="ontology-graph-detail-relations">
                  {incidents.map(incident => {
                    const directionLabel = incident.direction === 'incoming' ? '入向' : incident.direction === 'outgoing' ? '出向' : '自关联';
                    const otherLabel = incident.direction === 'incoming'
                      ? `来源：${incident.other.name}`
                      : incident.direction === 'outgoing'
                        ? `目标：${incident.other.name}`
                        : `关联自身：${incident.other.name}`;
                    return (
                      <li key={`${incident.relationIndex}-${incident.direction}`}>
                        <button
                          type="button"
                          className="moo-graph__relation-link"
                          data-testid="ontology-graph-relation-link"
                          data-direction={incident.direction}
                          data-other-id={incident.other.id}
                          title={incident.other.id === selected.id ? '当前关系连接同一对象类型' : `查看 ${incident.other.name}`}
                          onClick={() => onSelect(incident.other.id)}
                        >
                          <span className="moo-graph__relation-top">
                            <span className="moo-graph__relation-direction">{directionLabel}</span>
                            <span className="moo-graph__relation-name">{incident.relation.name}</span>
                          </span>
                          <span className="moo-graph__relation-other">{otherLabel}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="moo-graph__muted">该对象类型暂无关系。</p>
              )}
            </section>
          </div>
        </aside>
      )}
    </div>
  );
}

export default OntologyGraphHome;
