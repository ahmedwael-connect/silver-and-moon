import {
  type FieldDto,
  isFormulaField,
  isSequenceFieldReadonly,
  type ModelScope,
  type ModelWithFieldsDto,
  type OnDeleteAction,
  type OverviewAppDto,
  type OverviewModelDto,
} from "@erp/shared";

export type ErCardinality = "N:1" | "1:N" | "N:M";

export interface ErFieldSummary {
  id: string;
  apiName: string;
  label: string;
  type: FieldDto["type"];
  required: boolean;
  isFormula: boolean;
  isSequence: boolean;
  isRelation: boolean;
}

export interface ErNode {
  id: string;
  kind: "model" | "ghost";
  apiName: string;
  label: string;
  appApiName?: string;
  appLabel?: string;
  scope?: ModelScope;
  fields: ErFieldSummary[];
  totalFieldCount: number;
}

export interface ErEdge {
  id: string;
  sourceModelId: string;
  sourceModelApiName: string;
  sourceFieldApiName: string;
  sourceFieldLabel: string;
  targetModelId: string;
  targetModelApiName: string;
  targetAppApiName?: string;
  inverseFieldApiName?: string;
  inverseFieldLabel?: string;
  cardinality: ErCardinality;
  onDelete: OnDeleteAction;
  isSelfLoop: boolean;
  isCrossApp: boolean;
  hasDomainFilter: boolean;
}

export interface ErPosition {
  x: number;
  y: number;
}

export type ErLayoutMap = Record<string, ErPosition>;

export interface ErGraph {
  nodes: ErNode[];
  edges: ErEdge[];
}

export const ER_NODE_WIDTH = 264;
export const ER_NODE_HEADER_HEIGHT = 56;
export const ER_NODE_FIELD_ROW_HEIGHT = 24;
export const ER_NODE_FOOTER_HEIGHT = 38;
export const ER_MAX_VISIBLE_FIELDS = 8;
export const ER_GHOST_WIDTH = 220;
export const ER_GHOST_HEIGHT = 76;

const STORAGE_KEY_PREFIX = "erp:erLayout:";

function isRelationFieldType(type: FieldDto["type"]): boolean {
  return type === "many_to_one" || type === "one_to_many" || type === "many_to_many";
}

function isSequenceField(field: FieldDto): boolean {
  if (isSequenceFieldReadonly(field)) {
    return true;
  }
  const sequenceId = field.config?.sequenceId;
  return typeof sequenceId === "string" && sequenceId.length > 0;
}

function hasFieldDomainFilter(field: FieldDto): boolean {
  const domain = field.config?.domain;
  if (domain && typeof domain === "object" && !Array.isArray(domain)) {
    return Object.keys(domain).length > 0;
  }
  return false;
}

interface LookupTarget {
  model: OverviewModelDto;
  app: OverviewAppDto;
}

function buildOverviewModelLookup(overviewApps: OverviewAppDto[]): Map<string, LookupTarget> {
  const map = new Map<string, LookupTarget>();
  for (const app of overviewApps) {
    for (const model of app.models) {
      map.set(model.id, { model, app });
    }
  }
  return map;
}

function ensureGhostNode(
  targetModelId: string,
  relation: NonNullable<FieldDto["relation"]>,
  overviewLookup: Map<string, LookupTarget>,
  ghostNodes: Map<string, ErNode>,
): ErNode {
  const existing = ghostNodes.get(targetModelId);
  if (existing) {
    return existing;
  }
  const overviewHit = overviewLookup.get(targetModelId);
  const node: ErNode = {
    id: targetModelId,
    kind: "ghost",
    apiName: overviewHit?.model.apiName ?? relation.targetModelApiName ?? targetModelId,
    label:
      overviewHit?.model.label ??
      relation.targetModelLabel ??
      relation.targetModelApiName ??
      targetModelId,
    ...((overviewHit?.app.apiName ?? relation.targetAppApiName)
      ? { appApiName: overviewHit?.app.apiName ?? relation.targetAppApiName }
      : {}),
    ...(overviewHit?.app.label ? { appLabel: overviewHit.app.label } : {}),
    ...(overviewHit?.model.scope ? { scope: overviewHit.model.scope } : {}),
    fields: [],
    totalFieldCount: overviewHit?.model.fieldCount ?? 0,
  };
  ghostNodes.set(targetModelId, node);
  return node;
}

/**
 * Pure graph builder transforming loaded model details and the overview catalog
 * into ER diagram nodes (primary + cross-app ghosts) and deduplicated edges.
 */
export function buildErGraph(
  appModels: ModelWithFieldsDto[],
  overviewApps: OverviewAppDto[],
): ErGraph {
  const overviewLookup = buildOverviewModelLookup(overviewApps);
  const primaryModelById = new Map<string, ModelWithFieldsDto>();
  const fieldById = new Map<string, { model: ModelWithFieldsDto; field: FieldDto }>();
  const nodes: ErNode[] = [];
  const ghostNodes = new Map<string, ErNode>();

  for (const model of appModels) {
    primaryModelById.set(model.id, model);
    const modelOverview = overviewLookup.get(model.id);
    const fieldSummaries: ErFieldSummary[] = model.fields.map((field) => {
      fieldById.set(field.id, { model, field });
      return {
        id: field.id,
        apiName: field.apiName,
        label: field.label,
        type: field.type,
        required: field.required,
        isFormula: isFormulaField(field),
        isSequence: isSequenceField(field),
        isRelation: isRelationFieldType(field.type),
      };
    });

    nodes.push({
      id: model.id,
      kind: "model",
      apiName: model.apiName,
      label: model.label,
      ...(modelOverview?.app.apiName ? { appApiName: modelOverview.app.apiName } : {}),
      ...(modelOverview?.app.label ? { appLabel: modelOverview.app.label } : {}),
      scope: model.scope,
      fields: fieldSummaries,
      totalFieldCount: fieldSummaries.length,
    });
  }

  const edges: ErEdge[] = [];
  const consumedFieldIds = new Set<string>();

  // Pass 1: process one_to_many fields so paired inverse many_to_one fields collapse into a single 1:N edge.
  for (const model of appModels) {
    for (const field of model.fields) {
      if (field.type !== "one_to_many" || !field.relation) {
        continue;
      }
      const rel = field.relation;
      const targetModelId = rel.targetModelId;
      const targetPrimary = primaryModelById.get(targetModelId);
      const isCrossApp = !targetPrimary;
      const targetNode = isCrossApp
        ? ensureGhostNode(targetModelId, rel, overviewLookup, ghostNodes)
        : undefined;

      // Locate inverse many_to_one either by explicit inverseFieldId or back-reference on target model.
      let inverseEntry: { model: ModelWithFieldsDto; field: FieldDto } | undefined;
      if (rel.inverseFieldId) {
        inverseEntry = fieldById.get(rel.inverseFieldId);
      }
      if (!inverseEntry && targetPrimary) {
        const backRef = targetPrimary.fields.find(
          (candidate) =>
            candidate.type === "many_to_one" &&
            !consumedFieldIds.has(candidate.id) &&
            candidate.relation?.targetModelId === model.id &&
            (candidate.relation.inverseFieldId === field.id || candidate.id === rel.inverseFieldId),
        );
        if (backRef) {
          inverseEntry = { model: targetPrimary, field: backRef };
        }
      }

      consumedFieldIds.add(field.id);
      if (inverseEntry) {
        consumedFieldIds.add(inverseEntry.field.id);
      }

      const onDelete = inverseEntry?.field.relation?.onDelete ?? rel.onDelete;
      const hasDomainFilter =
        hasFieldDomainFilter(field) ||
        (inverseEntry ? hasFieldDomainFilter(inverseEntry.field) : false);

      edges.push({
        id: `edge_${field.id}`,
        sourceModelId: model.id,
        sourceModelApiName: model.apiName,
        sourceFieldApiName: field.apiName,
        sourceFieldLabel: field.label,
        targetModelId,
        targetModelApiName:
          targetPrimary?.apiName ?? targetNode?.apiName ?? rel.targetModelApiName ?? targetModelId,
        ...(isCrossApp && (targetNode?.appApiName ?? rel.targetAppApiName)
          ? { targetAppApiName: targetNode?.appApiName ?? rel.targetAppApiName }
          : {}),
        ...(inverseEntry
          ? {
              inverseFieldApiName: inverseEntry.field.apiName,
              inverseFieldLabel: inverseEntry.field.label,
            }
          : {}),
        cardinality: "1:N",
        onDelete,
        isSelfLoop: model.id === targetModelId,
        isCrossApp,
        hasDomainFilter,
      });
    }
  }

  // Pass 2: standalone many_to_one (N:1) and many_to_many (N:M) fields.
  for (const model of appModels) {
    for (const field of model.fields) {
      if (consumedFieldIds.has(field.id)) {
        continue;
      }
      if ((field.type !== "many_to_one" && field.type !== "many_to_many") || !field.relation) {
        continue;
      }
      const rel = field.relation;
      const targetModelId = rel.targetModelId;
      const targetPrimary = primaryModelById.get(targetModelId);
      const isCrossApp = !targetPrimary;
      const targetNode = isCrossApp
        ? ensureGhostNode(targetModelId, rel, overviewLookup, ghostNodes)
        : undefined;

      consumedFieldIds.add(field.id);

      edges.push({
        id: `edge_${field.id}`,
        sourceModelId: model.id,
        sourceModelApiName: model.apiName,
        sourceFieldApiName: field.apiName,
        sourceFieldLabel: field.label,
        targetModelId,
        targetModelApiName:
          targetPrimary?.apiName ?? targetNode?.apiName ?? rel.targetModelApiName ?? targetModelId,
        ...(isCrossApp && (targetNode?.appApiName ?? rel.targetAppApiName)
          ? { targetAppApiName: targetNode?.appApiName ?? rel.targetAppApiName }
          : {}),
        cardinality: field.type === "many_to_many" ? "N:M" : "N:1",
        onDelete: rel.onDelete,
        isSelfLoop: model.id === targetModelId,
        isCrossApp,
        hasDomainFilter: hasFieldDomainFilter(field),
      });
    }
  }

  return {
    nodes: [...nodes, ...ghostNodes.values()],
    edges,
  };
}

export function estimateNodeHeight(node: ErNode): number {
  if (node.kind === "ghost") {
    return ER_GHOST_HEIGHT;
  }
  const visibleCount = Math.min(node.fields.length, ER_MAX_VISIBLE_FIELDS);
  const extraRow = node.fields.length > ER_MAX_VISIBLE_FIELDS ? ER_NODE_FIELD_ROW_HEIGHT : 0;
  return (
    ER_NODE_HEADER_HEIGHT +
    visibleCount * ER_NODE_FIELD_ROW_HEIGHT +
    extraRow +
    ER_NODE_FOOTER_HEIGHT
  );
}

/**
 * Computes a deterministic connectivity-ordered grid layout for primary nodes
 * with cross-app ghost nodes aligned in an outer column.
 */
export function computeAutoLayout(graph: ErGraph): ErLayoutMap {
  const degree = new Map<string, number>();
  for (const node of graph.nodes) {
    degree.set(node.id, 0);
  }
  for (const edge of graph.edges) {
    degree.set(edge.sourceModelId, (degree.get(edge.sourceModelId) ?? 0) + 1);
    if (!edge.isSelfLoop) {
      degree.set(edge.targetModelId, (degree.get(edge.targetModelId) ?? 0) + 1);
    }
  }

  const primaryNodes = graph.nodes
    .filter((n) => n.kind === "model")
    .sort((a, b) => {
      const degDiff = (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0);
      if (degDiff !== 0) {
        return degDiff;
      }
      return a.apiName.localeCompare(b.apiName);
    });

  const ghostNodes = graph.nodes
    .filter((n) => n.kind === "ghost")
    .sort((a, b) => a.apiName.localeCompare(b.apiName));

  const positions: ErLayoutMap = {};
  const cols = Math.max(1, Math.min(3, Math.ceil(Math.sqrt(Math.max(1, primaryNodes.length)))));
  const colGap = 100;
  const rowGap = 64;
  const startX = 48;
  const startY = 48;

  const rowHeights = new Map<number, number>();
  primaryNodes.forEach((node, idx) => {
    const row = Math.floor(idx / cols);
    const height = estimateNodeHeight(node);
    const currentMax = rowHeights.get(row) ?? 0;
    if (height > currentMax) {
      rowHeights.set(row, height);
    }
  });

  const rowYOffset = new Map<number, number>();
  let runningY = startY;
  const totalRows = Math.ceil(primaryNodes.length / cols);
  for (let r = 0; r < totalRows; r += 1) {
    rowYOffset.set(r, runningY);
    runningY += (rowHeights.get(r) ?? 160) + rowGap;
  }

  primaryNodes.forEach((node, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    positions[node.id] = {
      x: startX + col * (ER_NODE_WIDTH + colGap),
      y: rowYOffset.get(row) ?? startY,
    };
  });

  const ghostX = startX + cols * (ER_NODE_WIDTH + colGap) + 24;
  let ghostY = startY;
  for (const ghost of ghostNodes) {
    positions[ghost.id] = { x: ghostX, y: ghostY };
    ghostY += ER_GHOST_HEIGHT + 36;
  }

  return positions;
}

function getStorageKey(appId: string): string {
  return `${STORAGE_KEY_PREFIX}${appId}`;
}

export function loadErLayout(appId: string): ErLayoutMap {
  if (typeof window === "undefined" || !appId) {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(getStorageKey(appId));
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const result: ErLayoutMap = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (
        value &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        "x" in value &&
        "y" in value &&
        typeof value.x === "number" &&
        typeof value.y === "number" &&
        Number.isFinite(value.x) &&
        Number.isFinite(value.y)
      ) {
        result[key] = { x: value.x, y: value.y };
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function saveErLayout(appId: string, positions: ErLayoutMap): void {
  if (typeof window === "undefined" || !appId) {
    return;
  }
  try {
    window.localStorage.setItem(getStorageKey(appId), JSON.stringify(positions));
  } catch {
    // Ignore storage quota or private-mode errors gracefully.
  }
}

export function clearErLayout(appId: string): void {
  if (typeof window === "undefined" || !appId) {
    return;
  }
  try {
    window.localStorage.removeItem(getStorageKey(appId));
  } catch {
    // Ignore storage errors gracefully.
  }
}

export interface ErEdgePath {
  path: string;
  labelX: number;
  labelY: number;
}

export interface ErRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Computes a smooth cubic Bézier SVG path and midpoint coordinates for a cardinality pill.
 */
export function computeEdgePath(
  fromNode: ErRect,
  toNode: ErRect,
  isSelfLoop: boolean,
  edgeIndex: number,
): ErEdgePath {
  if (isSelfLoop) {
    const startX = fromNode.x + fromNode.width;
    const startY = fromNode.y + 34 + (edgeIndex % 3) * 14;
    const loopOffset = 58 + (edgeIndex % 3) * 18;
    const endX = fromNode.x + fromNode.width;
    const endY = Math.min(fromNode.y + fromNode.height - 22, startY + 56);
    const c1x = startX + loopOffset;
    const c1y = startY - 24;
    const c2x = endX + loopOffset;
    const c2y = endY + 24;
    return {
      path: `M ${startX} ${startY} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${endX} ${endY}`,
      labelX: startX + loopOffset * 0.78,
      labelY: (startY + endY) / 2,
    };
  }

  const fromCenterX = fromNode.x + fromNode.width / 2;
  const fromCenterY = fromNode.y + fromNode.height / 2;
  const toCenterX = toNode.x + toNode.width / 2;
  const toCenterY = toNode.y + toNode.height / 2;

  const dx = toCenterX - fromCenterX;
  const dy = toCenterY - fromCenterY;
  const offset = ((edgeIndex % 3) - 1) * 18;

  if (Math.abs(dx) >= Math.abs(dy)) {
    const goingRight = dx >= 0;
    const startX = goingRight ? fromNode.x + fromNode.width : fromNode.x;
    const startY = fromCenterY + offset;
    const endX = goingRight ? toNode.x : toNode.x + toNode.width;
    const endY = toCenterY + offset;
    const curve = Math.max(60, Math.abs(endX - startX) * 0.45);
    const c1x = goingRight ? startX + curve : startX - curve;
    const c2x = goingRight ? endX - curve : endX + curve;
    return {
      path: `M ${startX} ${startY} C ${c1x} ${startY}, ${c2x} ${endY}, ${endX} ${endY}`,
      labelX: (startX + endX) / 2,
      labelY: (startY + endY) / 2 - 6,
    };
  }

  const goingDown = dy >= 0;
  const startX = fromCenterX + offset;
  const startY = goingDown ? fromNode.y + fromNode.height : fromNode.y;
  const endX = toCenterX + offset;
  const endY = goingDown ? toNode.y : toNode.y + toNode.height;
  const curve = Math.max(50, Math.abs(endY - startY) * 0.45);
  const c1y = goingDown ? startY + curve : startY - curve;
  const c2y = goingDown ? endY - curve : endY + curve;
  return {
    path: `M ${startX} ${startY} C ${startX} ${c1y}, ${endX} ${c2y}, ${endX} ${endY}`,
    labelX: (startX + endX) / 2,
    labelY: (startY + endY) / 2,
  };
}
