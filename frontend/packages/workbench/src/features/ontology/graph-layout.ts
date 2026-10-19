export type GraphNodeSize = 'compact' | 'standard' | 'comfortable';

export interface GraphNodeInput {
  id: string;
  name: string;
  key?: string;
  hierarchyLevel?: number;
}

export interface GraphEdgeInput {
  from: string;
  to: string;
  label: string;
  hierarchy?: boolean;
  direction?: string;
}

export interface GraphNodeMetrics {
  nodeWidth: number;
  nodeHeight: number;
  columnGap: number;
  rowGap: number;
  levelGap: number;
  maxRows: number;
  titleSize: number;
  detailSize: number;
  titleY: number;
  detailY: number;
}

export interface GraphNodeLayout extends GraphNodeInput {
  x: number;
  y: number;
  width: number;
  height: number;
  level: number;
  subColumn: number;
  row: number;
}

export interface GraphLayout {
  nodes: GraphNodeLayout[];
  positions: Map<string, GraphNodeLayout>;
  width: number;
  height: number;
  metrics: GraphNodeMetrics;
  maxRows: number;
  levelCount: number;
  cellWidth: number;
  cellHeight: number;
}

export interface GraphEdgeRoute {
  path: string;
  labelX: number;
  labelY: number;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

export const GRAPH_NODE_METRICS: Record<GraphNodeSize, GraphNodeMetrics> = {
  compact: {
    nodeWidth: 154,
    nodeHeight: 42,
    columnGap: 22,
    rowGap: 14,
    levelGap: 26,
    maxRows: 8,
    titleSize: 11,
    detailSize: 9,
    titleY: 17,
    detailY: 33,
  },
  standard: {
    nodeWidth: 176,
    nodeHeight: 50,
    columnGap: 28,
    rowGap: 18,
    levelGap: 32,
    maxRows: 7,
    titleSize: 12,
    detailSize: 9.5,
    titleY: 20,
    detailY: 38,
  },
  comfortable: {
    nodeWidth: 208,
    nodeHeight: 60,
    columnGap: 38,
    rowGap: 24,
    levelGap: 44,
    maxRows: 5,
    titleSize: 13,
    detailSize: 10,
    titleY: 24,
    detailY: 46,
  },
};

interface LevelGroup {
  level: number;
  nodes: GraphNodeInput[];
}

function orderedLevels(nodes: GraphNodeInput[], edges: GraphEdgeInput[]): LevelGroup[] {
  const ids = new Set(nodes.map(node => node.id));
  const next = new Map(nodes.map(node => [node.id, new Set<string>()]));
  const incoming = new Map(nodes.map(node => [node.id, 0]));
  for (const edge of edges) {
    if (!edge.hierarchy || edge.from === edge.to || !ids.has(edge.from) || !ids.has(edge.to)) continue;
    if (next.get(edge.from)!.has(edge.to)) continue;
    next.get(edge.from)!.add(edge.to);
    incoming.set(edge.to, incoming.get(edge.to)! + 1);
  }

  const queue = nodes.filter(node => incoming.get(node.id) === 0).map(node => node.id);
  const levels = new Map<string, number>();
  for (const id of queue) levels.set(id, 0);
  for (let index = 0; index < queue.length; index++) {
    for (const to of next.get(queue[index])!) {
      levels.set(to, Math.max(levels.get(to) || 0, (levels.get(queue[index]) || 0) + 1));
      incoming.set(to, incoming.get(to)! - 1);
      if (incoming.get(to) === 0) queue.push(to);
    }
  }

  // A cycle has no root. Keep every member visible in a deterministic band.
  for (const node of nodes) if (!levels.has(node.id)) levels.set(node.id, 0);

  const grouped = new Map<number, GraphNodeInput[]>();
  for (const node of nodes) {
    const level = levels.get(node.id) || 0;
    if (!grouped.has(level)) grouped.set(level, []);
    grouped.get(level)!.push(node);
  }
  return [...grouped.entries()]
    .sort(([a], [b]) => a - b)
    .map(([level, group]) => ({ level, nodes: group }));
}

/**
 * Places connected objects next to each other inside one hierarchy band.
 * Hierarchy links are weighted heavily so a parent's children stay close.
 */
function clusterOrder(group: GraphNodeInput[], edges: GraphEdgeInput[]): GraphNodeInput[] {
  if (group.length < 3) return group;
  const ids = new Set(group.map(node => node.id));
  const index = new Map(group.map((node, position) => [node.id, position]));
  const adjacency = new Map(group.map(node => [node.id, new Map<string, number>()]));
  for (const edge of edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to) || edge.from === edge.to) continue;
    const weight = edge.hierarchy ? 4 : 1;
    const forward = adjacency.get(edge.from)!;
    forward.set(edge.to, (forward.get(edge.to) || 0) + weight);
    const reverse = adjacency.get(edge.to)!;
    reverse.set(edge.from, (reverse.get(edge.from) || 0) + weight);
  }
  if ([...adjacency.values()].every(neighbours => neighbours.size === 0)) return group;

  const degree = (id: string) => [...adjacency.get(id)!.values()].reduce((sum, value) => sum + value, 0);
  const visited = new Set<string>();
  const result: GraphNodeInput[] = [];
  const seeds = [...group].sort((a, b) => degree(b.id) - degree(a.id) || index.get(a.id)! - index.get(b.id)!);
  for (const seed of seeds) {
    if (visited.has(seed.id)) continue;
    const pending = [seed.id];
    while (pending.length) {
      const id = pending.shift()!;
      if (visited.has(id)) continue;
      visited.add(id);
      result.push(group[index.get(id)!]!);
      const neighbours = [...adjacency.get(id)!.entries()]
        .filter(([neighbour]) => !visited.has(neighbour))
        .sort((a, b) => b[1] - a[1] || index.get(a[0])! - index.get(b[0])!);
      for (const [neighbour] of neighbours) if (!pending.includes(neighbour)) pending.push(neighbour);
    }
  }
  return result;
}

export function computeGraphLayout(
  nodes: GraphNodeInput[],
  edges: GraphEdgeInput[],
  size: GraphNodeSize = 'standard',
  options: { maxRows?: number } = {},
): GraphLayout {
  const preset = GRAPH_NODE_METRICS[size];
  // Give small and medium graphs breathing room without shrinking dense graphs.
  const metrics = nodes.length <= 24
    ? { ...preset, columnGap: preset.columnGap + 68, rowGap: preset.rowGap + 12 }
    : preset;
  const allowedRows = Math.max(1, Math.floor(options.maxRows ?? metrics.maxRows));
  const cellWidth = metrics.nodeWidth + metrics.columnGap;
  const cellHeight = metrics.nodeHeight + metrics.rowGap;
  const levels = orderedLevels(nodes, edges);
  const ordered = levels.map(group => ({ ...group, nodes: clusterOrder(group.nodes, edges) }));

  const shapes = ordered.map(group => {
    const columns = Math.max(1, Math.ceil(group.nodes.length / allowedRows));
    const rows = Math.max(1, Math.ceil(group.nodes.length / columns));
    return { ...group, columns, rows };
  });
  const maxRows = Math.max(1, ...shapes.map(shape => shape.rows));
  const placed: GraphNodeLayout[] = [];
  let cursorX = 0;
  let maxX = 0;
  let maxY = 0;

  for (const shape of shapes) {
    const levelHeight = shape.rows * cellHeight - metrics.rowGap;
    const fullHeight = maxRows * cellHeight - metrics.rowGap;
    const startY = Math.max(0, (fullHeight - levelHeight) / 2);
    const slots: { subColumn: number; row: number }[] = [];
    for (let subColumn = 0; subColumn < shape.columns; subColumn++) {
      for (let row = 0; row < shape.rows; row++) slots.push({ subColumn, row });
    }
    // Keep the hub in its own reading column, but center it vertically so its
    // long links fan out instead of stacking against the top edge.
    const hubSlotIndex = Math.min(shape.nodes.length - 1, Math.floor((shape.rows - 1) / 2));
    if (hubSlotIndex > 0) {
      const first = shape.nodes[0]!;
      shape.nodes[0] = shape.nodes[hubSlotIndex]!;
      shape.nodes[hubSlotIndex] = first;
    }
    for (let index = 0; index < shape.nodes.length; index++) {
      const node = shape.nodes[index]!;
      const { subColumn, row } = slots[index]!;
      const x = cursorX + subColumn * cellWidth;
      const y = startY + row * cellHeight;
      placed.push({
        ...node,
        x,
        y,
        width: metrics.nodeWidth,
        height: metrics.nodeHeight,
        level: shape.level,
        subColumn,
        row,
      });
      maxX = Math.max(maxX, x + metrics.nodeWidth);
      maxY = Math.max(maxY, y + metrics.nodeHeight);
    }
    cursorX += shape.columns * cellWidth + metrics.levelGap;
  }

  return {
    nodes: placed,
    positions: new Map(placed.map(node => [node.id, node])),
    width: Math.max(1, maxX),
    height: Math.max(1, maxY),
    metrics,
    maxRows,
    levelCount: ordered.length,
    cellWidth,
    cellHeight,
  };
}

function cubicMidpoint(
  startX: number,
  startY: number,
  firstX: number,
  firstY: number,
  secondX: number,
  secondY: number,
  endX: number,
  endY: number,
) {
  return {
    x: (startX + 3 * firstX + 3 * secondX + endX) / 8,
    y: (startY + 3 * firstY + 3 * secondY + endY) / 8,
  };
}

export function routeGraphEdge(
  source: GraphNodeLayout,
  target: GraphNodeLayout,
  metrics: GraphNodeMetrics,
  lane = 0,
  laneCount = 1,
  preferLeft = false,
): GraphEdgeRoute {
  const centerOffset = lane - (laneCount - 1) / 2;
  const startMiddleY = source.y + source.height / 2;
  const endMiddleY = target.y + target.height / 2;

  if (source.id === target.id) {
    const bulge = 42 + Math.abs(centerOffset) * 18;
    const startX = source.x + source.width;
    const startY = source.y + source.height * 0.3;
    const endX = source.x + source.width;
    const endY = source.y + source.height * 0.7;
    const firstX = startX + bulge;
    const firstY = startY - 18;
    const secondX = endX + bulge;
    const secondY = endY + 18;
    const middle = cubicMidpoint(startX, startY, firstX, firstY, secondX, secondY, endX, endY);
    return {
      path: `M${startX},${startY} C${firstX},${firstY} ${secondX},${secondY} ${endX},${endY}`,
      labelX: middle.x,
      labelY: middle.y,
      startX,
      startY,
      endX,
      endY,
    };
  }

  if (Math.abs(source.x - target.x) < 0.5) {
    const side = preferLeft ? -1 : 1;
    const bulge = 46 + lane * 18;
    const goingDown = target.y >= source.y;
    const startX = side < 0 ? source.x : source.x + source.width;
    const startY = goingDown ? source.y + source.height * 0.7 : source.y + source.height * 0.3;
    const endX = side < 0 ? target.x : target.x + target.width;
    const endY = goingDown ? target.y + target.height * 0.3 : target.y + target.height * 0.7;
    const firstX = startX + side * bulge;
    const firstY = startY + (goingDown ? 16 : -16);
    const secondX = endX + side * bulge;
    const secondY = endY + (goingDown ? -16 : 16);
    const middle = cubicMidpoint(startX, startY, firstX, firstY, secondX, secondY, endX, endY);
    return {
      path: `M${startX},${startY} C${firstX},${firstY} ${secondX},${secondY} ${endX},${endY}`,
      labelX: middle.x,
      labelY: middle.y,
      startX,
      startY,
      endX,
      endY,
    };
  }

  const forward = target.x > source.x;
  const startX = forward ? source.x + source.width : source.x;
  const endX = forward ? target.x : target.x + target.width;
  const rowArc = Math.abs(startMiddleY - endMiddleY) < 2 ? 28 + Math.abs(centerOffset) * 14 : 0;
  const verticalOffset = centerOffset * 16;
  const startY = startMiddleY;
  const endY = endMiddleY;
  const firstX = startX + (endX - startX) * 0.42;
  const secondX = startX + (endX - startX) * 0.58;
  const firstY = startY + verticalOffset + (rowArc ? rowArc : 0);
  const secondY = endY + verticalOffset + (rowArc ? rowArc : 0);
  const middle = cubicMidpoint(startX, startY, firstX, firstY, secondX, secondY, endX, endY);
  return {
    path: `M${startX},${startY} C${firstX},${firstY} ${secondX},${secondY} ${endX},${endY}`,
    labelX: middle.x,
    labelY: middle.y,
    startX,
    startY,
    endX,
    endY,
  };
}
