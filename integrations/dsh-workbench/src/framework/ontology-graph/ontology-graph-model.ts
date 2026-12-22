import type { OrbitModel, OrbitObject, OrbitRelation } from '../ontology-orbit-model.ts';

/**
 * Pure geometry and presentation helpers for the formal home ontology graph.
 * The graph is deliberately deterministic: the same published model always
 * produces the same layout, independent of browser measurements or timers.
 */

export interface OntologyGraphLayoutOptions {
  nodeWidth?: number;
  nodeHeight?: number;
  columnGap?: number;
  rowGap?: number;
  componentGap?: number;
}

export const ONTOLOGY_GRAPH_WIDE_LAYOUT: Required<OntologyGraphLayoutOptions> = Object.freeze({
  nodeWidth: 184, nodeHeight: 66, columnGap: 34, rowGap: 72, componentGap: 56,
});
export const ONTOLOGY_GRAPH_COMPACT_LAYOUT: Required<OntologyGraphLayoutOptions> = Object.freeze({
  nodeWidth: 148, nodeHeight: 60, columnGap: 16, rowGap: 50, componentGap: 40,
});

export const ONTOLOGY_GRAPH_MIN_SCALE = 0.15;
export const ONTOLOGY_GRAPH_MAX_SCALE = 2.4;
export const ONTOLOGY_GRAPH_MAX_FIT_SCALE = 1.05;
const LAYOUT_MARGIN = 56;

export interface OntologyGraphNode {
  id: string;
  object: OrbitObject;
  x: number;
  y: number;
  width: number;
  height: number;
  level: number;
  degree: number;
}

export interface OntologyGraphEdgeLabel {
  x: number;
  y: number;
  width: number;
  text: string;
}

export interface OntologyGraphEdge {
  index: number;
  relation: OrbitRelation;
  path: string;
  label: OntologyGraphEdgeLabel | null;
}

export interface OntologyGraphLayout {
  nodes: OntologyGraphNode[];
  edges: OntologyGraphEdge[];
  width: number;
  height: number;
}

export interface OntologyGraphView {
  x: number;
  y: number;
  scale: number;
}

interface Point { x: number; y: number }
interface Box { left: number; top: number; right: number; bottom: number }

const round = (value: number, digits = 2) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

function cubicPath(p0: Point, p1: Point, p2: Point, p3: Point): { path: string; midpoint: Point } {
  const f = (value: number) => round(value);
  return {
    path: `M ${f(p0.x)} ${f(p0.y)} C ${f(p1.x)} ${f(p1.y)}, ${f(p2.x)} ${f(p2.y)}, ${f(p3.x)} ${f(p3.y)}`,
    midpoint: {
      x: (p0.x + 3 * p1.x + 3 * p2.x + p3.x) / 8,
      y: (p0.y + 3 * p1.y + 3 * p2.y + p3.y) / 8,
    },
  };
}

function estimateLabelWidth(value: string, fontSize = 11): number {
  let width = 0;
  for (const character of value) {
    width += (character.codePointAt(0) ?? 0) > 0x2e7f ? fontSize : fontSize * 0.6;
  }
  return width;
}

/** Keep SVG edge labels compact; the detail panel and title always hold the full name. */
export function truncateOntologyGraphLabel(value: string, maxWidth = 172): string {
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (estimateLabelWidth(normalized) <= maxWidth) return normalized;
  const ellipsisWidth = estimateLabelWidth('…');
  let result = '';
  let width = 0;
  for (const character of normalized) {
    const next = estimateLabelWidth(character);
    if (width + next + ellipsisWidth > maxWidth) break;
    result += character;
    width += next;
  }
  return `${result || normalized.slice(0, 1)}…`;
}

function boxesOverlap(left: Box, right: Box): boolean {
  return left.left < right.right && left.right > right.left && left.top < right.bottom && left.bottom > right.top;
}

function edgeGeometry(a: OntologyGraphNode, b: OntologyGraphNode, offset: number, allNodes: readonly OntologyGraphNode[]): { path: string; midpoint: Point } {
  if (a.id === b.id) {
    // A concise loop above the node for a self-relation.
    const loop = 46 + Math.abs(offset) * 1.1;
    const shift = offset * 0.85;
    const left = a.x - a.width * 0.22 + shift;
    const right = a.x + a.width * 0.22 + shift;
    const top = a.y - a.height / 2;
    return cubicPath(
      { x: left, y: top },
      { x: left - 3, y: top - loop },
      { x: right + 3, y: top - loop },
      { x: right, y: top },
    );
  }

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const sameRow = Math.abs(dy) < 0.5;

  if (!sameRow) {
    if (dy > 0) {
      // Forward edge: emerge from the lower side of the source and enter the upper side of the target.
      const shift = Math.max(-a.width * 0.32, Math.min(a.width * 0.32, dx * 0.16));
      const from: Point = { x: a.x + shift + offset * 0.55, y: a.y + a.height / 2 };
      const to: Point = { x: b.x - shift * 0.72 + offset * 0.55, y: b.y - b.height / 2 };
      const bend = Math.max(24, Math.min(94, dy * 0.46));
      return cubicPath(
        from,
        { x: from.x + offset * 0.48, y: from.y + bend },
        { x: to.x + offset * 0.48, y: to.y - bend },
        to,
      );
    }
    // Back edge: route around the right side so it never cuts through the layered rows.
    const side = Math.max(a.x + a.width / 2, b.x + b.width / 2) + 34 + Math.abs(offset) * 0.7 + Math.abs(dy) * 0.025;
    const from: Point = { x: a.x + a.width / 2, y: a.y + offset * 0.28 };
    const to: Point = { x: b.x + b.width / 2, y: b.y + offset * 0.28 };
    return cubicPath(
      from,
      { x: side + Math.abs(offset) * 0.4, y: from.y },
      { x: side + Math.abs(offset) * 0.4, y: to.y },
      to,
    );
  }

  // Same layered row: adjacent forward edges can connect directly. Anything passing over a
  // sibling or pointing backwards takes an arc above the row.
  const leftX = Math.min(a.x, b.x);
  const rightX = Math.max(a.x, b.x);
  const blocked = allNodes.some(node => node.id !== a.id && node.id !== b.id
    && Math.abs(node.y - a.y) < 0.5 && node.x > leftX && node.x < rightX);
  const forward = b.x > a.x;
  if (forward && !blocked) {
    const from: Point = { x: a.x + a.width / 2, y: a.y + offset };
    const to: Point = { x: b.x - b.width / 2, y: b.y + offset };
    const midX = (from.x + to.x) / 2;
    return cubicPath(from, { x: midX, y: from.y }, { x: midX, y: to.y }, to);
  }
  const arch = 48 + Math.abs(offset) * 1.35;
  const from: Point = { x: a.x, y: a.y - a.height / 2 };
  const to: Point = { x: b.x, y: b.y - b.height / 2 };
  return cubicPath(
    from,
    { x: a.x - 4, y: from.y - arch - offset * 0.2 },
    { x: b.x + 4, y: to.y - arch - offset * 0.2 },
    to,
  );
}

/**
 * Build a deterministic top-down layered graph. Connected components come from relation and
 * parent links; roots prefer nodes without incoming relations or a parent. Within each layer
 * nodes are ordered by the barycenter of their neighbors one layer above to reduce crossings.
 */
export function layoutOntologyGraph(
  objects: readonly OrbitObject[],
  relations: readonly OrbitRelation[],
  options: OntologyGraphLayoutOptions = {},
): OntologyGraphLayout {
  const config = { ...ONTOLOGY_GRAPH_WIDE_LAYOUT, ...options };
  const { nodeWidth, nodeHeight, columnGap, rowGap, componentGap } = config;
  if (objects.length === 0) return { nodes: [], edges: [], width: 0, height: 0 };

  const indexById = new Map<string, number>();
  for (const [index, object] of objects.entries()) {
    if (!indexById.has(object.id)) indexById.set(object.id, index);
  }
  const idByIndex = new Map<number, string>();
  for (const [id, index] of indexById) idByIndex.set(index, id);
  const uniqueByIndex = new Map<number, OrbitObject>();
  for (const [id, index] of indexById) uniqueByIndex.set(index, objects[index]!);

  const adjacent: Array<Set<number>> = Array.from({ length: objects.length }, () => new Set<number>());
  const incomingRelation = new Array<number>(objects.length).fill(0);
  const incidentRelations = new Array<number>(objects.length).fill(0);
  for (const relation of relations) {
    const a = indexById.get(relation.a);
    const b = indexById.get(relation.b);
    if (a === undefined || b === undefined) continue;
    incidentRelations[a] = (incidentRelations[a] ?? 0) + 1;
    if (a !== b) incidentRelations[b] = (incidentRelations[b] ?? 0) + 1;
    incomingRelation[b] = (incomingRelation[b] ?? 0) + 1;
    if (a !== b) {
      adjacent[a]!.add(b);
      adjacent[b]!.add(a);
    }
  }
  const hasParent = new Array<boolean>(objects.length).fill(false);
  for (const [index, object] of objects.entries()) {
    if (!indexById.has(object.id) || indexById.get(object.id) !== index) continue;
    const parent = object.parentId ? indexById.get(object.parentId) : undefined;
    if (parent !== undefined && parent !== index) {
      hasParent[index] = true;
      adjacent[index]!.add(parent);
      adjacent[parent]!.add(index);
    }
  }

  const visited = new Set<number>();
  const components: Array<{ levels: Map<number, number>; rows: number[][]; maxLevel: number; width: number }> = [];
  const slotWidth = nodeWidth + columnGap;
  for (const startIndex of indexById.values()) {
    if (visited.has(startIndex)) continue;
    // Collect the whole component first so the root can be chosen by connectivity.
    const stack = [startIndex];
    const members: number[] = [];
    visited.add(startIndex);
    while (stack.length) {
      const current = stack.pop()!;
      members.push(current);
      for (const neighbor of adjacent[current]!) {
        if (!visited.has(neighbor)) { visited.add(neighbor); stack.push(neighbor); }
      }
    }
    members.sort((left, right) => left - right);
    const root = members.slice().sort((left, right) => {
      const leftSource = incomingRelation[left] === 0 && !hasParent[left] ? 1 : 0;
      const rightSource = incomingRelation[right] === 0 && !hasParent[right] ? 1 : 0;
      return rightSource - leftSource || adjacent[right]!.size - adjacent[left]!.size || left - right;
    })[0]!;
    const levels = new Map<number, number>([[root, 0]]);
    const queue = [root];
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const current = queue[cursor]!;
      const nextLevel = levels.get(current)! + 1;
      const neighbors = [...adjacent[current]!].sort((left, right) => left - right);
      for (const neighbor of neighbors) {
        if (levels.has(neighbor)) continue;
        levels.set(neighbor, nextLevel);
        queue.push(neighbor);
      }
    }
    for (const member of members) if (!levels.has(member)) levels.set(member, 0);
    const maxLevel = Math.max(...levels.values());
    const rows: number[][] = Array.from({ length: maxLevel + 1 }, () => []);
    for (const member of members) rows[levels.get(member)!]!.push(member);
    for (let level = 1; level <= maxLevel; level += 1) {
      const previousOrder = new Map(rows[level - 1]!.map((member, position) => [member, position]));
      const barycenter = (member: number) => {
        let total = 0;
        let found = 0;
        for (const neighbor of adjacent[member]!) {
          if (levels.get(neighbor) !== level - 1) continue;
          total += previousOrder.get(neighbor) ?? 0;
          found += 1;
        }
        return found ? total / found : Number.MAX_SAFE_INTEGER;
      };
      rows[level]!.sort((left, right) => barycenter(left) - barycenter(right) || left - right);
    }
    const width = Math.max(...rows.map(row => row.length * slotWidth - columnGap));
    components.push({ levels, rows, maxLevel, width });
  }

  const worldWidth = Math.max(...components.map(component => component.width));
  const positions = new Map<number, { x: number; y: number; level: number }>();
  let cursorY = 0;
  for (const component of components) {
    for (let level = 0; level <= component.maxLevel; level += 1) {
      const row = component.rows[level]!;
      const rowWidth = row.length * slotWidth - columnGap;
      const startX = (worldWidth - rowWidth) / 2;
      for (const [position, member] of row.entries()) {
        positions.set(member, {
          x: startX + position * slotWidth + nodeWidth / 2 + LAYOUT_MARGIN,
          y: cursorY + level * (nodeHeight + rowGap) + nodeHeight / 2 + LAYOUT_MARGIN,
          level,
        });
      }
    }
    cursorY += component.maxLevel * (nodeHeight + rowGap) + nodeHeight + componentGap;
  }
  const contentHeight = cursorY - componentGap;
  const nodes: OntologyGraphNode[] = [];
  for (const index of [...indexById.values()].sort((left, right) => left - right)) {
    const position = positions.get(index)!;
    nodes.push({
      id: idByIndex.get(index) ?? objects[index]!.id,
      object: uniqueByIndex.get(index) ?? objects[index]!,
      x: round(position.x),
      y: round(position.y),
      width: nodeWidth,
      height: nodeHeight,
      level: position.level,
      degree: incidentRelations[index] ?? 0,
    });
  }
  const nodeById = new Map(nodes.map(node => [node.id, node]));

  // Parallel relation types between the same pair fan out instead of drawing one line on top of another.
  const parallelGroups = new Map<string, number[]>();
  for (const [index, relation] of relations.entries()) {
    if (!nodeById.has(relation.a) || !nodeById.has(relation.b)) continue;
    const key = [relation.a, relation.b].sort().join('\u0000');
    const group = parallelGroups.get(key) ?? [];
    group.push(index);
    parallelGroups.set(key, group);
  }
  const edges: OntologyGraphEdge[] = [];
  for (const [index, relation] of relations.entries()) {
    const a = nodeById.get(relation.a);
    const b = nodeById.get(relation.b);
    if (!a || !b) continue;
    const group = parallelGroups.get([relation.a, relation.b].sort().join('\u0000')) ?? [index];
    const position = Math.max(0, group.indexOf(index));
    const offset = (position - (group.length - 1) / 2) * 17;
    const geometry = edgeGeometry(a, b, offset, nodes);
    const text = truncateOntologyGraphLabel(relation.name, 164);
    const width = Math.min(180, Math.max(34, Math.ceil(estimateLabelWidth(text)) + 16));
    const labelBox: Box = {
      left: geometry.midpoint.x - width / 2,
      right: geometry.midpoint.x + width / 2,
      top: geometry.midpoint.y - 11,
      bottom: geometry.midpoint.y + 11,
    };
    const overlapsNode = nodes.some(node => boxesOverlap(labelBox, {
      left: node.x - node.width / 2 - 5,
      right: node.x + node.width / 2 + 5,
      top: node.y - node.height / 2 - 5,
      bottom: node.y + node.height / 2 + 5,
    }));
    edges.push({
      index,
      relation,
      path: geometry.path,
      label: overlapsNode ? null : {
        x: round(geometry.midpoint.x),
        y: round(geometry.midpoint.y),
        width,
        text,
      },
    });
  }
  return {
    nodes,
    edges,
    width: round(worldWidth + LAYOUT_MARGIN * 2),
    height: round(contentHeight + LAYOUT_MARGIN * 2),
  };
}

export function clampOntologyGraphScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  return Math.min(ONTOLOGY_GRAPH_MAX_SCALE, Math.max(ONTOLOGY_GRAPH_MIN_SCALE, scale));
}

/** Fit the whole graph inside a viewport with breathing room, never magnifying tiny graphs excessively. */
export function fitOntologyGraphView(
  layoutWidth: number,
  layoutHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  padding = 28,
): OntologyGraphView {
  const safeViewportWidth = Math.max(1, Number.isFinite(viewportWidth) ? viewportWidth : 1);
  const safeViewportHeight = Math.max(1, Number.isFinite(viewportHeight) ? viewportHeight : 1);
  const safeLayoutWidth = Math.max(1, Number.isFinite(layoutWidth) ? layoutWidth : 1);
  const safeLayoutHeight = Math.max(1, Number.isFinite(layoutHeight) ? layoutHeight : 1);
  const inset = Number.isFinite(padding) ? Math.max(0, padding) : 0;
  const availableWidth = Math.max(1, safeViewportWidth - inset * 2);
  const availableHeight = Math.max(1, safeViewportHeight - inset * 2);
  const rawScale = Math.min(availableWidth / safeLayoutWidth, availableHeight / safeLayoutHeight);
  const scale = Math.min(ONTOLOGY_GRAPH_MAX_FIT_SCALE, Math.max(ONTOLOGY_GRAPH_MIN_SCALE, rawScale));
  return {
    x: round((safeViewportWidth - safeLayoutWidth * scale) / 2),
    y: round((safeViewportHeight - safeLayoutHeight * scale) / 2),
    scale: round(scale, 4),
  };
}

/** Zoom around a viewport-relative anchor so the world point under the pointer stays fixed. */
export function zoomOntologyGraphView(view: OntologyGraphView, factor: number, anchorX: number, anchorY: number): OntologyGraphView {
  if (!Number.isFinite(factor) || factor <= 0) return view;
  const scale = round(clampOntologyGraphScale(view.scale * factor), 4);
  if (scale === round(view.scale, 4)) return view;
  const ratio = scale / view.scale;
  return {
    x: round(anchorX - (anchorX - view.x) * ratio),
    y: round(anchorY - (anchorY - view.y) * ratio),
    scale,
  };
}

export function panOntologyGraphView(view: OntologyGraphView, deltaX: number, deltaY: number): OntologyGraphView {
  if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return view;
  if (deltaX === 0 && deltaY === 0) return view;
  return { ...view, x: round(view.x + deltaX), y: round(view.y + deltaY) };
}

const LIFECYCLE_LABELS: Record<string, string> = {
  active: '启用', inactive: '停用', draft: '草稿', published: '已发布',
  archived: '已归档', deprecated: '已废弃', disabled: '已禁用', pending: '待生效',
};

export function formatOntologyLifecycle(value: string): string {
  const normalized = value.trim();
  return LIFECYCLE_LABELS[normalized.toLowerCase()] ?? normalized;
}

export interface OntologyGraphIncident {
  relationIndex: number;
  relation: OrbitRelation;
  direction: 'incoming' | 'outgoing' | 'self';
  other: OrbitObject;
}

/** All relations touching one object type, expressed from that type's point of view. */
export function ontologyGraphIncidents(model: Pick<OrbitModel, 'objects' | 'relations'>, objectId: string): OntologyGraphIncident[] {
  const byId = new Map(model.objects.map(object => [object.id, object]));
  const selected = byId.get(objectId);
  if (!selected) return [];
  const incidents: OntologyGraphIncident[] = [];
  for (const [relationIndex, relation] of model.relations.entries()) {
    if (relation.a === objectId && relation.b === objectId) {
      incidents.push({ relationIndex, relation, direction: 'self', other: selected });
      continue;
    }
    if (relation.a === objectId) {
      const other = byId.get(relation.b);
      if (other) incidents.push({ relationIndex, relation, direction: 'outgoing', other });
      continue;
    }
    if (relation.b === objectId) {
      const other = byId.get(relation.a);
      if (other) incidents.push({ relationIndex, relation, direction: 'incoming', other });
    }
  }
  return incidents;
}

export function ontologyGraphStats(model: Pick<OrbitModel, 'objects' | 'relations'>): { objects: number; relations: number; properties: number } {
  return {
    objects: model.objects.length,
    relations: model.relations.length,
    properties: model.objects.reduce((total, object) => total + object.properties.length, 0),
  };
}
