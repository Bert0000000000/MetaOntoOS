import OntologySchemaGraph from './schema/OntologySchemaGraph';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { OntologyModel } from '../../contracts/ontology.ts';
import { records } from '../../services/modeling-helpers.ts';
import {
  computeGraphLayout,
  GRAPH_NODE_METRICS,
  routeGraphEdge,
  type GraphEdgeInput,
  type GraphNodeInput,
  type GraphNodeSize,
} from './graph-layout.ts';

const VIEW_WIDTH = 1100;
const VIEW_HEIGHT = 560;
const VIEW_PADDING = 44;
const MIN_ZOOM = 0.08;
const MAX_ZOOM = 2.6;
const NODE_SIZE_KEY = 'metaontoos.ontology.graph.nodeSize.v1';
const NODE_SIZE_NAMES: Record<GraphNodeSize, string> = {
  compact: '紧凑',
  standard: '标准',
  comfortable: '宽松',
};

function readNodeSize(): GraphNodeSize {
  if (typeof window === 'undefined') return 'standard';
  try {
    const saved = window.localStorage.getItem(NODE_SIZE_KEY);
    if (saved === 'compact' || saved === 'standard' || saved === 'comfortable') return saved;
  } catch {
    // A blocked storage area only means the preference stays in memory.
  }
  return 'standard';
}

function clip(value: string, limit: number): string {
  const characters = [...value];
  return characters.length > limit ? `${characters.slice(0, Math.max(1, limit - 1)).join('')}…` : value;
}

function directionName(direction: string): string {
  return direction === 'bidirectional' ? '双向' : direction === 'forward' ? '单向' : direction === 'undirected' ? '无向' : direction;
}

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

export function Topology({
  nodes,
  edges,
  label,
  onSelect,
  toolbarLeft,
  emptyLabel = '尚无已保存的拓扑节点。',
  compact = false,
}: {
  nodes: GraphNodeInput[];
  edges: GraphEdgeInput[];
  label: string;
  onSelect?: (id: string) => void;
  toolbarLeft?: React.ReactNode;
  emptyLabel?: string;
  compact?: boolean;
}) {
  const arrowId = `moo-graph-arrow-${useId().replace(/:/g, '')}`;
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; panX: number; panY: number; moved: boolean; captured: boolean; nodeId?: string; originX: number; originY: number; unit: number; nodeScale: number } | null>(null);
  const suppressClickRef = useRef(false);
  const [nodeSize, setNodeSize] = useState<GraphNodeSize>(readNodeSize);
  const [offsets, setOffsets] = useState<Record<string, { x: number; y: number }>>({});
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [hotEdge, setHotEdge] = useState<number | null>(null);
  const [viewportWidth, setViewportWidth] = useState(VIEW_WIDTH);

  const nodesKey = nodes.map(node => `${node.id}:${node.name}:${node.key || ''}:${node.hierarchyLevel || ''}`).join('|');
  const edgesKey = edges.map(edge => `${edge.from}:${edge.to}:${edge.label}:${edge.hierarchy ? 1 : 0}:${edge.direction || ''}`).join('|');
  const baseRows = GRAPH_NODE_METRICS[nodeSize].maxRows;
  const maxRows = viewportWidth < 560 ? Math.max(baseRows, 12) : viewportWidth < 860 ? Math.max(baseRows, 9) : baseRows;
  const baseLayout = useMemo(
    () => computeGraphLayout(nodes, edges, nodeSize, { maxRows }),
    [nodesKey, edgesKey, nodeSize, maxRows],
  );

  const layout = useMemo(() => {
    const placed = baseLayout.nodes.map(node => ({ ...node,
      x: node.x + (offsets[node.id]?.x || 0), y: node.y + (offsets[node.id]?.y || 0),
    }));
    return { ...baseLayout, nodes: placed, positions: new Map(placed.map(node => [node.id, node])) };
  }, [baseLayout, offsets]);

  const visibleEdges = useMemo(() => {
    const ids = new Set(nodes.map(node => node.id));
    return edges.filter(edge => ids.has(edge.from) && ids.has(edge.to));
  }, [edgesKey, nodesKey]);
  const relations = visibleEdges.filter(edge => !edge.hierarchy);
  const focusRelations = focusId ? visibleEdges.filter(edge => edge.from === focusId || edge.to === focusId) : [];
  const pairKeys = visibleEdges.map(edge => JSON.stringify([edge.from, edge.to].sort()));
  const pairCounts = new Map<string, number>();
  const usedLanes = new Map<string, number>();
  for (const pair of pairKeys) pairCounts.set(pair, (pairCounts.get(pair) || 0) + 1);
  const lanes = pairKeys.map(pair => {
    const lane = usedLanes.get(pair) || 0;
    usedLanes.set(pair, lane + 1);
    return lane;
  });

  const related = useMemo(() => {
    if (!focusId) return null;
    const ids = new Set([focusId]);
    for (const edge of visibleEdges) {
      if (edge.from === focusId || edge.to === focusId) {
        ids.add(edge.from);
        ids.add(edge.to);
      }
    }
    return ids;
  }, [focusId, edgesKey, nodesKey]);
  const names = useMemo(() => new Map(nodes.map(node => [node.id, node.name])), [nodesKey]);

  const fitScale = Math.min(
    1.15,
    Math.max(
      0.08,
      Math.min(
        (VIEW_WIDTH - VIEW_PADDING * 2) / Math.max(1, layout.width),
        (VIEW_HEIGHT - VIEW_PADDING * 2) / Math.max(1, layout.height),
      ),
    ),
  );
  const scale = fitScale * zoom;
  const transform = `translate(${VIEW_WIDTH / 2 + pan.x} ${VIEW_HEIGHT / 2 + pan.y}) scale(${scale}) translate(${-layout.width / 2} ${-layout.height / 2})`;

  useEffect(() => {
    const element = viewportRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(entries => {
      const width = entries[0]?.contentRect.width;
      if (width && width > 0) setViewportWidth(width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const zoomWithWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      setZoom(value => clampZoom(value * (event.deltaY < 0 ? 1.12 : 0.89)));
    };
    element.addEventListener('wheel', zoomWithWheel, { passive: false });
    return () => element.removeEventListener('wheel', zoomWithWheel);
  }, []);

  useEffect(() => {
    setOffsets({});
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setFocusId(null);
    setHotEdge(null);
  }, [nodeSize, nodesKey]);

  const resetView = () => {
    if (!layout.nodes.length) return;
    const left = Math.min(...layout.nodes.map(node => node.x)) - VIEW_PADDING;
    const top = Math.min(...layout.nodes.map(node => node.y)) - VIEW_PADDING;
    const right = Math.max(...layout.nodes.map(node => node.x + node.width)) + VIEW_PADDING;
    const bottom = Math.max(...layout.nodes.map(node => node.y + node.height)) + VIEW_PADDING;
    const nextZoom = clampZoom(Math.min(VIEW_WIDTH / (right - left), VIEW_HEIGHT / (bottom - top)) / fitScale);
    setZoom(nextZoom);
    setPan({ x: (layout.width / 2 - (left + right) / 2) * fitScale * nextZoom,
      y: (layout.height / 2 - (top + bottom) / 2) * fitScale * nextZoom });
  };
  const rearrange = () => {
    setOffsets({});
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const changeNodeSize = (value: string) => {
    if (value !== 'compact' && value !== 'standard' && value !== 'comfortable') return;
    setNodeSize(value);
    try {
      window.localStorage.setItem(NODE_SIZE_KEY, value);
    } catch {
      // Keep the in-memory preference when storage is unavailable.
    }
  };

  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as Element | null;
    if (target?.closest?.('button, select, input, summary') || dragRef.current) return;
    const nodeId = target?.closest('[data-node-id]')?.getAttribute('data-node-id') || undefined;
    const matrix = viewportRef.current?.querySelector('svg')?.getScreenCTM();
    if (!matrix) return;
    suppressClickRef.current = false;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      panX: pan.x,
      panY: pan.y,
      moved: false,
      captured: false,
      nodeId,
      originX: nodeId ? offsets[nodeId]?.x || 0 : 0,
      originY: nodeId ? offsets[nodeId]?.y || 0 : 0,
      unit: 1 / matrix.a,
      nodeScale: scale,
    };
    setDragging(true);
  };

  const moveDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const x = event.clientX - drag.startX;
    const y = event.clientY - drag.startY;
    if (!drag.moved && Math.abs(x) + Math.abs(y) > 4) {
      drag.moved = true;
      // Capture only after a real drag so a normal click still targets the node.
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.captured = true;
    }
    if (drag.moved) {
      if (drag.nodeId) {
        const id = drag.nodeId;
        setOffsets(current => ({ ...current, [id]: {
          x: drag.originX + x * drag.unit / drag.nodeScale,
          y: drag.originY + y * drag.unit / drag.nodeScale,
        } }));
        setFocusId(id);
      } else setPan({ x: drag.panX + x * drag.unit, y: drag.panY + y * drag.unit });
    }
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (drag.captured) {
      try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* Already released. */ }
    }
    setDragging(false);
    suppressClickRef.current = drag.moved;
    if (drag.nodeId) setFocusId(null);
  };

  const activate = (id: string) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    onSelect?.(id);
  };

  return (
    <>
      {(toolbarLeft || !compact) && (
        <div className="moo-graph-toolbar">
          <div className="moo-graph-toolbar-search">{toolbarLeft}</div>
          <div className="moo-graph-controls" role="group" aria-label="图谱视图控制">
            <div className="moo-graph-zoom" role="group" aria-label="图谱缩放">
              <button type="button" aria-label="缩小图谱" title="缩小图谱" disabled={!nodes.length} onClick={() => setZoom(value => clampZoom(value / 1.25))}>−</button>
              <output aria-label="当前缩放" aria-live="polite">{Math.round(zoom * 100)}%</output>
              <button type="button" aria-label="放大图谱" title="放大图谱" disabled={!nodes.length} onClick={() => setZoom(value => clampZoom(value * 1.25))}>+</button>
              <button type="button" className="moo-graph-fit" aria-label="适应画布" title="适应画布" disabled={!nodes.length} onClick={resetView}>适应画布</button>
            </div>
            <button type="button" className="moo-graph-rearrange" disabled={!nodes.length} onClick={rearrange}>重新布局</button>
            <label className="moo-graph-size">
              <span>节点</span>
              <select aria-label="节点尺寸" value={nodeSize} onChange={event => changeNodeSize(event.target.value)}>
                {(Object.keys(NODE_SIZE_NAMES) as GraphNodeSize[]).map(value => <option key={value} value={value}>{NODE_SIZE_NAMES[value]}</option>)}
              </select>
            </label>
          </div>
        </div>
      )}
      <div
        ref={viewportRef}
        className={`moo-modeling-graph${compact ? ' is-compact' : ''}${dragging ? ' is-dragging' : ''}`}
        data-graph-node-count={nodes.length}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onDoubleClick={event => { if (!(event.target as Element).closest('[data-node-id]')) resetView(); }}
      >
        <svg role="group" aria-label={label} viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`} preserveAspectRatio="xMidYMid meet">
          <defs>
            <marker id={arrowId} markerWidth="6" markerHeight="6" refX="8" refY="3" orient="auto-start-reverse">
              <path className="moo-graph-arrow-business" d="M0 0L8 3L0 6" />
            </marker>
            <marker id={`${arrowId}-hierarchy`} markerWidth="6" markerHeight="6" refX="8" refY="3" orient="auto-start-reverse">
              <path className="moo-graph-arrow-hierarchy" d="M0 0L8 3L0 6" />
            </marker>
          </defs>
          <g transform={transform}>
            <g className="moo-graph-edges">
              {visibleEdges.map((edge, index) => {
                const source = layout.positions.get(edge.from);
                const target = layout.positions.get(edge.to);
                if (!source || !target) return null;
                const direction = edge.direction || 'forward';
                const route = routeGraphEdge(source, target, layout.metrics, lanes[index], pairCounts.get(pairKeys[index]!) || 1, !edge.hierarchy);
                const relationNumber = edge.hierarchy ? 0 : relations.indexOf(edge) + 1;
                const nodeActive = Boolean(focusId && (edge.from === focusId || edge.to === focusId));
                const hot = hotEdge === index;
                const active = nodeActive || hot;
                const muted = Boolean(focusId && !nodeActive && !hot);
                const markerId = edge.hierarchy ? `${arrowId}-hierarchy` : arrowId;
                return (
                  <g
                    key={`${edge.from}-${edge.to}-${index}`}
                    aria-label={`${edge.label} · ${directionName(direction)}`}
                    className={`moo-graph-edge${edge.hierarchy ? ' is-hierarchy' : ''}${active ? ' is-active' : ''}${hot ? ' is-hot' : ''}${muted ? ' is-muted' : ''}`}
                    onMouseEnter={() => setHotEdge(index)}
                    onMouseLeave={() => setHotEdge(current => current === index ? null : current)}
                  >
                    <title>{`${edge.label} · ${directionName(direction)}`}</title>
                    <path className="moo-graph-edge-hit" d={route.path} fill="none" stroke="transparent" strokeWidth="12" />
                    <path className="moo-graph-edge-halo" d={route.path} fill="none" vectorEffect="non-scaling-stroke" />
                    <path
                      className="moo-graph-edge-line"
                      d={route.path}
                      fill="none"
                      stroke="currentColor"
                      strokeDasharray={edge.hierarchy ? '5 4' : undefined}
                      vectorEffect="non-scaling-stroke"
                      markerStart={direction === 'bidirectional' ? `url(#${markerId})` : undefined}
                      markerEnd={direction === 'forward' || direction === 'bidirectional' ? `url(#${markerId})` : undefined}
                    />
                    {!edge.hierarchy && active && (
                      <>
                        <circle className="moo-graph-edge-badge" cx={route.labelX} cy={route.labelY} r="9.5" />
                        <text className="moo-graph-edge-number" x={route.labelX} y={route.labelY + 3.2} textAnchor="middle">{relationNumber}</text>
                      </>
                    )}
                  </g>
                );
              })}
            </g>
            <g className="moo-graph-nodes">
              {layout.nodes.map(node => {
                const isFocus = node.id === focusId;
                const isRelated = Boolean(related?.has(node.id));
                const isMuted = Boolean(focusId && !isRelated);
                const metrics = layout.metrics;
                const titleLimit = Math.max(5, Math.floor((node.width - 24) / (metrics.titleSize * 0.95)));
                const titleY = node.hierarchyLevel ? node.height * 0.42 : node.height / 2 + metrics.titleSize * 0.35;
                return (
                  <g
                    key={node.id}
                    data-node-id={node.id}
                    className={`moo-graph-node${isFocus ? ' is-focus' : ''}${isRelated && !isFocus ? ' is-related' : ''}${isMuted ? ' is-muted' : ''}`}
                    transform={`translate(${node.x},${node.y})`}
                    role={onSelect ? 'button' : undefined}
                    tabIndex={onSelect ? 0 : undefined}
                    aria-label={node.name}
                    onMouseEnter={() => setFocusId(node.id)}
                    onMouseLeave={() => setFocusId(current => current === node.id ? null : current)}
                    onFocus={() => setFocusId(node.id)}
                    onBlur={() => setFocusId(current => current === node.id ? null : current)}
                    onClick={() => activate(node.id)}
                    onKeyDown={event => {
                      suppressClickRef.current = false;
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        activate(node.id);
                      }
                    }}
                  >
                    <title>{`${node.name}${node.hierarchyLevel ? ` · ${node.hierarchyLevel}级对象` : ""}`}</title>
                    <rect className="moo-graph-node-card" width={node.width} height={node.height} rx="7" vectorEffect="non-scaling-stroke" />
                    <rect className="moo-graph-node-accent" width="3" height={node.height} rx="1.5" />
                    <text className="moo-graph-node-title" x="12" y={titleY} fontSize={metrics.titleSize}>{clip(node.name, titleLimit)}</text>
                    {node.hierarchyLevel && <text className="moo-graph-node-level" x="12" y={node.height * 0.8}>{node.hierarchyLevel === 1 ? "一级对象" : node.hierarchyLevel === 2 ? "二级对象" : `${node.hierarchyLevel}级对象`}</text>}
                  </g>
                );
              })}
            </g>
            <g className="moo-graph-edge-labels" aria-hidden="true">
              {(() => {
                if (hotEdge === null) return null;
                const edge = visibleEdges[hotEdge];
                if (!edge || edge.hierarchy) return null;
                const source = layout.positions.get(edge.from);
                const target = layout.positions.get(edge.to);
                if (!source || !target) return null;
                const route = routeGraphEdge(source, target, layout.metrics, lanes[hotEdge], pairCounts.get(pairKeys[hotEdge]!) || 1, true);
                return <text className="moo-graph-edge-label" x={route.labelX} y={route.labelY - 14} textAnchor="middle">{clip(edge.label, 24)}</text>;
              })()}
            </g>
          </g>
        </svg>
        {!nodes.length && <div className="moo-graph-empty"><p>{emptyLabel}</p></div>}
        {nodes.length > 0 && (focusId ? (
          <div className="moo-graph-focus-strip" role="status">
            <strong>{names.get(focusId)}</strong>
            <span className="moo-graph-focus-count">{focusRelations.length} 条相邻关系</span>
            <div className="moo-graph-focus-chips">
              {focusRelations.slice(0, 6).map((edge, index) => (
                <span key={`${edge.from}-${edge.to}-${index}`}>
                  <b>{edge.hierarchy ? '层' : relations.indexOf(edge) + 1}</b>
                  {edge.label}{edge.hierarchy ? '' : ` · ${directionName(edge.direction || 'forward')}`}
                </span>
              ))}
              {focusRelations.length > 6 && <span>+{focusRelations.length - 6}</span>}
            </div>
          </div>
        ) : <div className="moo-graph-hint">拖动卡片调整位置 · 拖动空白平移 · Ctrl / ⌘ + 滚轮缩放</div>)}
      </div>
      {(relations.length > 0 || (!compact && nodes.length > 0)) && (
        <div className={`moo-graph-details${compact || !nodes.length ? ' is-single' : ''}`}>
          {relations.length > 0 && (
            <details className="moo-graph-legend">
              <summary><span>关系图例</span><span>{relations.length} 条</span></summary>
              <p>虚线：组织归属 · 实线：业务关系 · 箭头：关系方向。数字对应关系定义；悬停节点可聚焦相邻关系。</p>
              <ol>
                {relations.map((edge, index) => (
                  <li key={`${edge.from}-${edge.to}-${index}`}>
                    <strong>{index + 1}. {edge.label}</strong>
                    <span>{names.get(edge.from)} {edge.direction === 'bidirectional' ? '↔' : edge.direction === 'undirected' ? '—' : '→'} {names.get(edge.to)}</span>
                  </li>
                ))}
              </ol>
            </details>
          )}
          {!compact && nodes.length > 0 && (
            <details className="moo-graph-objects">
              <summary><span>对象索引</span><span>{nodes.length} 个</span></summary>
              <div className="moo-modeling-cards moo-graph-object-list">
                {nodes.map(node => <button type="button" key={node.id} onClick={() => onSelect?.(node.id)}>{node.name}</button>)}
              </div>
            </details>
          )}
        </div>
      )}
    </>
  );
}

export function ModelingGraph({ model, onObject }: { model: OntologyModel; onObject: (id: string) => void }) {
  const [selected, setSelected] = useState('');
  const [selectedRelation, setSelectedRelation] = useState('');
  const objects = model.working.objects;
  const objectsById = new Map(objects.map(object => [object.id, object]));
  const objectLevel = (id: string) => {
    let level = 1;
    const visited = new Set([id]);
    let parent = objectsById.get(id)?.parentId;
    while (parent && objectsById.has(parent) && !visited.has(parent)) {
      visited.add(parent); level++; parent = objectsById.get(parent)?.parentId;
    }
    return level;
  };
  const classes = useMemo(() => objects.map(object => ({ id: object.id, name: object.name,
    description: object.description || '', properties: object.properties || [], hierarchyLevel: objectLevel(object.id),
  })), [objects]);
  const relationships = useMemo(() => [
    ...model.working.relations.map((relation, index) => ({ id: String(relation.id ?? `relation:${index}`), name: String(relation.name),
      source: String(relation.from), target: String(relation.to), direction: String(relation.direction || 'forward'), cardinality: String(relation.cardinality || ''),
    })),
    ...objects.flatMap(object => {
      const discovery = object.discovery;
      const parent = discovery && typeof discovery === 'object' && !Array.isArray(discovery)
        ? (discovery as Record<string, unknown>).parentClassId : undefined;
      // Display-only evidence: never translate a proposed superclass into parentId.
      return typeof parent === 'string' && parent !== object.id && objectsById.has(parent)
        ? [{ id: `subtype:${object.id}`, name: '是一种（识别建议）', source: object.id, target: parent, kind: 'subtype' as const }]
        : [];
    }),
    ...objects.filter(object => object.parentId && objectsById.has(object.parentId)).map(object => ({
      id: `hierarchy:${object.id}`, name: '父子归属', source: object.id, target: object.parentId, kind: 'inheritance' as const,
    })),
  ], [objects, model.working.relations]);
  return <section className="moo-modeling-panel moo-graph-panel">
    <OntologySchemaGraph classes={classes} relationships={relationships} selected={selected}
      onSelect={setSelected} onOpen={onObject} selectedRelation={selectedRelation} onRelationSelect={setSelectedRelation}
      layoutKey="metaontoos-model-workbench" compact />
  </section>;
}

export function FlowTopology({ value }: { value: Record<string, unknown> }) {
  const steps = records(value.steps);
  return (
    <Topology
      nodes={steps.map(step => ({ id: String(step.id), name: String(step.name || step.id) }))}
      edges={steps.flatMap(step => (Array.isArray(step.nextIds) ? step.nextIds : []).map(to => ({ from: String(step.id), to: String(to), label: String(step.kind) })))}
      label="语义编排后续步骤拓扑"
      compact
    />
  );
}
