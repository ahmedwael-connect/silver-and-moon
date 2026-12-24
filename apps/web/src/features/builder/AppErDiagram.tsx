import type { ModelWithFieldsDto, OverviewAppDto } from "@erp/shared";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  ExternalLink,
  Filter,
  GitFork,
  GripHorizontal,
  KeyRound,
  LayoutGrid,
  Maximize2,
  Plus,
  Search,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  buildErGraph,
  clearErLayout,
  computeAutoLayout,
  computeEdgePath,
  ER_GHOST_HEIGHT,
  ER_GHOST_WIDTH,
  ER_MAX_VISIBLE_FIELDS,
  ER_NODE_WIDTH,
  type ErEdge,
  type ErLayoutMap,
  type ErNode,
  estimateNodeHeight,
  loadErLayout,
  saveErLayout,
} from "@/features/builder/er-diagram";
import { OneToManyWizardDialog } from "@/features/builder/OneToManyWizardDialog";
import { fetchModelDetail } from "@/lib/api/meta";
import { queryKeys } from "@/lib/query-keys";

export interface AppErDiagramProps {
  app: OverviewAppDto;
  overviewApps: OverviewAppDto[];
}

const MIN_ZOOM = 50;
const MAX_ZOOM = 175;
const ZOOM_STEP = 15;

interface DragState {
  mode: "node" | "pan";
  nodeId?: string;
  startClientX: number;
  startClientY: number;
  originX: number;
  originY: number;
}

export function AppErDiagram({ app, overviewApps }: AppErDiagramProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const [searchTerm, setSearchTerm] = useState("");
  const [zoom, setZoom] = useState(100);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [savedLayout, setSavedLayout] = useState<ErLayoutMap>(() => loadErLayout(app.id));
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardParentId, setWizardParentId] = useState<string>(app.models[0]?.id ?? "");
  const [dragState, setDragState] = useState<DragState | null>(null);

  // Keep layout synced when switching between apps
  useEffect(() => {
    setSavedLayout(loadErLayout(app.id));
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setWizardParentId(app.models[0]?.id ?? "");
    setPan({ x: 0, y: 0 });
    setZoom(100);
  }, [app.id, app.models]);

  const modelQueries = useQueries({
    queries: app.models.map((m) => ({
      queryKey: queryKeys.meta.model(m.id),
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchModelDetail(m.id, signal),
      staleTime: 30_000,
    })),
  });

  const isLoading = modelQueries.some((q) => q.isPending);
  const loadedModels = useMemo(() => {
    const models: ModelWithFieldsDto[] = [];
    for (const q of modelQueries) {
      if (q.data) {
        models.push(q.data);
      }
    }
    return models;
  }, [modelQueries]);

  const graph = useMemo(
    () => buildErGraph(loadedModels, overviewApps),
    [loadedModels, overviewApps],
  );

  const autoLayout = useMemo(() => computeAutoLayout(graph), [graph]);

  const positions = useMemo<ErLayoutMap>(() => {
    const merged: ErLayoutMap = { ...autoLayout };
    for (const node of graph.nodes) {
      const custom = savedLayout[node.id];
      if (custom) {
        merged[node.id] = custom;
      }
    }
    return merged;
  }, [autoLayout, savedLayout, graph.nodes]);

  const canvasBounds = useMemo(() => {
    let maxX = 960;
    let maxY = 560;
    for (const node of graph.nodes) {
      const pos = positions[node.id];
      if (!pos) continue;
      const width = node.kind === "ghost" ? ER_GHOST_WIDTH : ER_NODE_WIDTH;
      const height = estimateNodeHeight(node);
      maxX = Math.max(maxX, pos.x + width + 140);
      maxY = Math.max(maxY, pos.y + height + 120);
    }
    return { width: maxX, height: maxY };
  }, [graph.nodes, positions]);

  const normalizedSearch = searchTerm.trim().toLowerCase();
  const matchingNodeIds = useMemo(() => {
    if (!normalizedSearch) {
      return null;
    }
    const matches = new Set<string>();
    for (const node of graph.nodes) {
      const nodeHit =
        node.label.toLowerCase().includes(normalizedSearch) ||
        node.apiName.toLowerCase().includes(normalizedSearch) ||
        (node.appApiName?.toLowerCase().includes(normalizedSearch) ?? false);
      const fieldHit = node.fields.some(
        (f) =>
          f.label.toLowerCase().includes(normalizedSearch) ||
          f.apiName.toLowerCase().includes(normalizedSearch),
      );
      if (nodeHit || fieldHit) {
        matches.add(node.id);
      }
    }
    return matches;
  }, [graph.nodes, normalizedSearch]);

  const selectedEdge: ErEdge | null = useMemo(
    () => graph.edges.find((e) => e.id === selectedEdgeId) ?? null,
    [graph.edges, selectedEdgeId],
  );

  const wizardParentModel: ModelWithFieldsDto | undefined = useMemo(() => {
    const bySelected = selectedNodeId
      ? loadedModels.find((m) => m.id === selectedNodeId)
      : undefined;
    if (bySelected) return bySelected;
    const byDropdown = loadedModels.find((m) => m.id === wizardParentId);
    return byDropdown ?? loadedModels[0];
  }, [loadedModels, selectedNodeId, wizardParentId]);

  const handleZoomOut = (): void => {
    setZoom((prev) => Math.max(MIN_ZOOM, prev - ZOOM_STEP));
  };

  const handleZoomIn = (): void => {
    setZoom((prev) => Math.min(MAX_ZOOM, prev + ZOOM_STEP));
  };

  const handleFitToView = useCallback((): void => {
    const el = viewportRef.current;
    if (!el || graph.nodes.length === 0) {
      setZoom(100);
      setPan({ x: 0, y: 0 });
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }
    const contentWidth = canvasBounds.width - 80;
    const contentHeight = canvasBounds.height - 80;
    const scaleX = rect.width / contentWidth;
    const scaleY = rect.height / contentHeight;
    const nextZoom = Math.round(
      Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.min(scaleX, scaleY) * 100)),
    );
    setZoom(nextZoom);
    setPan({ x: 0, y: 0 });
  }, [canvasBounds.height, canvasBounds.width, graph.nodes.length]);

  const handleAutoArrange = (): void => {
    clearErLayout(app.id);
    setSavedLayout({});
    setPan({ x: 0, y: 0 });
    toast.success(t("builder.erDiagram.layoutResetToast"));
  };

  const handleNodeHandlePointerDown = (e: PointerEvent<HTMLDivElement>, node: ErNode): void => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const currentPos = positions[node.id] ?? { x: 48, y: 48 };
    setSelectedNodeId(node.kind === "model" ? node.id : null);
    setDragState({
      mode: "node",
      nodeId: node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: currentPos.x,
      originY: currentPos.y,
    });
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handleCanvasPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    setSelectedEdgeId(null);
    setDragState({
      mode: "pan",
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: pan.x,
      originY: pan.y,
    });
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    if (!dragState) return;
    const dx = e.clientX - dragState.startClientX;
    const dy = e.clientY - dragState.startClientY;

    if (dragState.mode === "pan") {
      setPan({ x: dragState.originX + dx, y: dragState.originY + dy });
      return;
    }

    if (dragState.mode === "node" && dragState.nodeId) {
      const scale = zoom / 100;
      const nextX = Math.max(16, Math.round(dragState.originX + dx / scale));
      const nextY = Math.max(16, Math.round(dragState.originY + dy / scale));
      const targetId = dragState.nodeId;
      setSavedLayout((prev) => ({
        ...prev,
        [targetId]: { x: nextX, y: nextY },
      }));
    }
  };

  const handlePointerUp = (): void => {
    if (!dragState) return;
    if (dragState.mode === "node") {
      saveErLayout(app.id, { ...positions, ...savedLayout });
    }
    setDragState(null);
  };

  const handleEdgeKeyDown = (e: KeyboardEvent<SVGGElement>, edgeId: string): void => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setSelectedEdgeId(edgeId);
    }
  };

  const handleRelationCreated = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.meta.overview() });
    await Promise.all(
      app.models.map((m) =>
        queryClient.invalidateQueries({ queryKey: queryKeys.meta.model(m.id) }),
      ),
    );
    toast.success(t("builder.erDiagram.relationAddedToast"));
  };

  const edgeGeometry = useMemo(() => {
    const nodeById = new Map<string, ErNode>(graph.nodes.map((n) => [n.id, n]));
    return graph.edges
      .map((edge, idx) => {
        const fromNode = nodeById.get(edge.sourceModelId);
        const toNode = nodeById.get(edge.targetModelId);
        const fromPos = positions[edge.sourceModelId];
        const toPos = positions[edge.targetModelId];
        if (!fromNode || !toNode || !fromPos || !toPos) {
          return null;
        }
        const fromRect = {
          x: fromPos.x,
          y: fromPos.y,
          width: fromNode.kind === "ghost" ? ER_GHOST_WIDTH : ER_NODE_WIDTH,
          height: fromNode.kind === "ghost" ? ER_GHOST_HEIGHT : estimateNodeHeight(fromNode),
        };
        const toRect = {
          x: toPos.x,
          y: toPos.y,
          width: toNode.kind === "ghost" ? ER_GHOST_WIDTH : ER_NODE_WIDTH,
          height: toNode.kind === "ghost" ? ER_GHOST_HEIGHT : estimateNodeHeight(toNode),
        };
        const geometry = computeEdgePath(fromRect, toRect, edge.isSelfLoop, idx);
        return { edge, geometry };
      })
      .filter((item): item is { edge: ErEdge; geometry: ReturnType<typeof computeEdgePath> } =>
        Boolean(item),
      );
  }, [graph.edges, graph.nodes, positions]);

  const ghostCount = graph.nodes.filter((n) => n.kind === "ghost").length;
  const primaryCount = graph.nodes.filter((n) => n.kind === "model").length;
  const selectedEdgeSourceLabel = selectedEdge
    ? `${selectedEdge.sourceModelApiName}.${selectedEdge.sourceFieldApiName}`
    : "";
  const selectedEdgeTargetLabel = selectedEdge
    ? selectedEdge.inverseFieldApiName
      ? `${selectedEdge.targetModelApiName}.${selectedEdge.inverseFieldApiName}`
      : selectedEdge.targetModelApiName
    : "";

  return (
    <div
      className="space-y-3"
      role="region"
      aria-label={t("builder.erDiagram.regionLabel")}
      data-testid="app-er-diagram"
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-56">
            <Search
              className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t("builder.erDiagram.searchPlaceholder")}
              aria-label={t("builder.erDiagram.searchPlaceholder")}
              data-testid="er-search-input"
              className="h-9 ps-8"
            />
          </div>

          <div className="flex items-center gap-1 rounded-md border bg-background p-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={handleZoomOut}
              disabled={zoom <= MIN_ZOOM}
              aria-label={t("builder.erDiagram.zoomOut")}
              data-testid="er-zoom-out-btn"
            >
              <ZoomOut className="h-4 w-4" aria-hidden="true" />
            </Button>
            <span
              className="min-w-12 text-center font-mono text-xs font-medium text-foreground"
              data-testid="er-zoom-value"
            >
              {t("builder.erDiagram.zoomPercent", { value: zoom })}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={handleZoomIn}
              disabled={zoom >= MAX_ZOOM}
              aria-label={t("builder.erDiagram.zoomIn")}
              data-testid="er-zoom-in-btn"
            >
              <ZoomIn className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleFitToView}
            data-testid="er-fit-btn"
          >
            <Maximize2 className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("builder.erDiagram.fitToView")}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleAutoArrange}
            data-testid="er-auto-arrange-btn"
          >
            <LayoutGrid className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("builder.erDiagram.autoArrange")}</span>
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!app.isLocked && app.models.length > 1 && (
            <select
              value={selectedNodeId ?? wizardParentId}
              onChange={(e) => {
                setSelectedNodeId(e.target.value);
                setWizardParentId(e.target.value);
              }}
              aria-label={t("builder.erDiagram.parentModelLabel")}
              data-testid="er-parent-model-select"
              className="h-9 rounded-md border border-input bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {app.models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          )}
          <Button
            type="button"
            size="sm"
            disabled={Boolean(app.isLocked) || loadedModels.length === 0}
            onClick={() => setWizardOpen(true)}
            data-testid="er-add-relation-btn"
          >
            <Plus className="me-1.5 h-4 w-4" aria-hidden="true" />
            <span>{t("builder.erDiagram.addRelation")}</span>
          </Button>
        </div>
      </div>

      {/* Summary strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-3">
          <span>{t("builder.erDiagram.modelsCount", { count: primaryCount })}</span>
          <span>{t("builder.erDiagram.relationsCount", { count: graph.edges.length })}</span>
          {ghostCount > 0 && (
            <span>{t("builder.erDiagram.crossAppCount", { count: ghostCount })}</span>
          )}
        </div>
        <span>{t("builder.erDiagram.dragHint")}</span>
      </div>

      {/* Interactive Canvas */}
      <div
        ref={viewportRef}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        dir="ltr"
        data-testid="er-canvas-viewport"
        className="relative h-[560px] w-full cursor-grab overflow-auto rounded-lg border bg-muted/30 active:cursor-grabbing"
        style={{
          backgroundImage:
            "radial-gradient(circle, hsl(var(--border) / 0.85) 1px, transparent 1px)",
          backgroundSize: "20px 20px",
        }}
      >
        {isLoading && loadedModels.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            {t("builder.erDiagram.loading")}
          </div>
        ) : (
          <div
            className="relative origin-top-left"
            style={{
              width: `${canvasBounds.width}px`,
              height: `${canvasBounds.height}px`,
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom / 100})`,
            }}
          >
            {/* SVG Edges Layer */}
            <svg
              className="pointer-events-none absolute inset-0"
              width={canvasBounds.width}
              height={canvasBounds.height}
              aria-hidden="true"
            >
              {edgeGeometry.map(({ edge, geometry }) => {
                const isSelected = edge.id === selectedEdgeId;
                const dimmed =
                  matchingNodeIds !== null &&
                  !matchingNodeIds.has(edge.sourceModelId) &&
                  !matchingNodeIds.has(edge.targetModelId);
                return (
                  <g
                    key={edge.id}
                    role="button"
                    tabIndex={0}
                    data-testid={`er-edge-${edge.sourceFieldApiName}`}
                    aria-label={t("builder.erDiagram.edgeAriaLabel", {
                      source: `${edge.sourceModelApiName}.${edge.sourceFieldApiName}`,
                      target: edge.targetModelApiName,
                      cardinality: edge.cardinality,
                    })}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setSelectedEdgeId(edge.id);
                    }}
                    onKeyDown={(ev) => handleEdgeKeyDown(ev, edge.id)}
                    className="pointer-events-auto cursor-pointer focus:outline-none"
                    style={{ opacity: dimmed ? 0.2 : 1 }}
                  >
                    {/* Wide invisible hit target for easy clicking */}
                    <path d={geometry.path} fill="none" stroke="transparent" strokeWidth={14} />
                    <path
                      d={geometry.path}
                      fill="none"
                      strokeWidth={isSelected ? 2.5 : 1.75}
                      strokeDasharray={edge.isCrossApp ? "6 4" : undefined}
                      className={
                        isSelected
                          ? "stroke-primary"
                          : edge.isCrossApp
                            ? "stroke-muted-foreground"
                            : "stroke-primary/65"
                      }
                    />
                    <rect
                      x={geometry.labelX - 20}
                      y={geometry.labelY - 10}
                      width={40}
                      height={20}
                      rx={10}
                      className={
                        isSelected
                          ? "fill-primary stroke-primary"
                          : "fill-card stroke-border hover:stroke-primary"
                      }
                      strokeWidth={1}
                    />
                    <text
                      x={geometry.labelX}
                      y={geometry.labelY + 4}
                      textAnchor="middle"
                      className={`font-mono text-[10px] font-semibold ${
                        isSelected ? "fill-primary-foreground" : "fill-foreground"
                      }`}
                    >
                      {edge.cardinality}
                    </text>
                  </g>
                );
              })}
            </svg>

            {/* HTML Nodes Layer */}
            {graph.nodes.map((node) => {
              const pos = positions[node.id] ?? { x: 48, y: 48 };
              const dimmed = matchingNodeIds !== null && !matchingNodeIds.has(node.id);
              const isSelected = node.id === selectedNodeId;

              if (node.kind === "ghost") {
                const ghostTarget = node.appApiName
                  ? `/builder/apps/${node.appApiName}/models/${node.apiName}`
                  : null;
                return (
                  <div
                    key={node.id}
                    data-testid={`er-ghost-${node.apiName}`}
                    onPointerDown={(e) => e.stopPropagation()}
                    className={`absolute start-0 top-0 rounded-lg border-2 border-dashed border-muted-foreground/50 bg-card/90 p-3 shadow-sm transition-opacity ${
                      dimmed ? "opacity-25" : "opacity-100"
                    }`}
                    style={{
                      width: `${ER_GHOST_WIDTH}px`,
                      transform: `translate(${pos.x}px, ${pos.y}px)`,
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {node.label}
                        </p>
                        <p className="truncate font-mono text-[11px] text-muted-foreground">
                          {node.appApiName ? `${node.appApiName}.${node.apiName}` : node.apiName}
                        </p>
                      </div>
                      <Badge variant="outline" className="shrink-0 text-[10px]">
                        {t("builder.erDiagram.crossAppBadge")}
                      </Badge>
                    </div>
                    {ghostTarget && (
                      <Link
                        to={ghostTarget}
                        className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span>{t("builder.erDiagram.openStudio")}</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                );
              }

              const visibleFields = node.fields.slice(0, ER_MAX_VISIBLE_FIELDS);
              const hiddenCount = Math.max(0, node.fields.length - ER_MAX_VISIBLE_FIELDS);

              return (
                <div
                  key={node.id}
                  data-testid={`er-node-${node.apiName}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedNodeId(node.id);
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  className={`absolute start-0 top-0 overflow-hidden rounded-lg border bg-card shadow-sm transition-opacity ${
                    isSelected ? "border-primary ring-2 ring-primary/30" : "border-border"
                  } ${dimmed ? "opacity-25" : "opacity-100"}`}
                  style={{
                    width: `${ER_NODE_WIDTH}px`,
                    transform: `translate(${pos.x}px, ${pos.y}px)`,
                  }}
                >
                  {/* Draggable Header */}
                  <div
                    data-testid={`er-node-handle-${node.apiName}`}
                    onPointerDown={(e) => handleNodeHandlePointerDown(e, node)}
                    className="flex cursor-move select-none items-start justify-between gap-2 border-b bg-muted/60 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <GripHorizontal
                          className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                        <h3 className="truncate text-sm font-semibold text-foreground">
                          {node.label}
                        </h3>
                      </div>
                      <p className="truncate ps-5 font-mono text-[11px] text-muted-foreground">
                        {node.apiName}
                      </p>
                    </div>
                    <Badge variant="secondary" className="shrink-0 text-[10px]">
                      {node.scope === "company"
                        ? t("builder.models.scopeCompany")
                        : t("builder.models.scopeShared")}
                    </Badge>
                  </div>

                  {/* Fields */}
                  <div className="divide-y divide-border/50 px-3 py-1">
                    {visibleFields.length === 0 ? (
                      <p className="py-2 text-xs text-muted-foreground">
                        {t("builder.erDiagram.noFields")}
                      </p>
                    ) : (
                      visibleFields.map((field) => (
                        <div
                          key={field.id}
                          className="flex h-6 items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-1">
                            {field.isRelation && (
                              <GitFork
                                className="h-3 w-3 shrink-0 text-primary"
                                aria-hidden="true"
                              />
                            )}
                            {field.required && !field.isRelation && (
                              <KeyRound
                                className="h-2.5 w-2.5 shrink-0 text-amber-600 dark:text-amber-400"
                                aria-hidden="true"
                              />
                            )}
                            <span className="truncate font-mono text-[11px] text-foreground">
                              {field.apiName}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            {field.isFormula && (
                              <Badge variant="outline" className="h-4 px-1 text-[9px]">
                                <Sparkles className="me-0.5 h-2.5 w-2.5" aria-hidden="true" />
                                {t("builder.erDiagram.formulaBadge")}
                              </Badge>
                            )}
                            {field.isSequence && (
                              <Badge variant="outline" className="h-4 px-1 text-[9px]">
                                {t("builder.erDiagram.sequenceBadge")}
                              </Badge>
                            )}
                            <span className="font-mono text-[10px] text-muted-foreground">
                              {field.type}
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                    {hiddenCount > 0 && (
                      <p className="py-1 text-[11px] font-medium text-muted-foreground">
                        {t("builder.erDiagram.moreFields", { count: hiddenCount })}
                      </p>
                    )}
                  </div>

                  {/* Footer */}
                  <div className="flex items-center justify-between border-t bg-muted/20 px-3 py-1.5">
                    <span className="text-[11px] text-muted-foreground">
                      {t("builder.models.fieldCount", { count: node.totalFieldCount })}
                    </span>
                    <Link
                      to={`/builder/apps/${app.apiName}/models/${node.apiName}`}
                      data-testid={`er-open-studio-${node.apiName}`}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span>{t("builder.erDiagram.openStudio")}</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Edge Details Bar */}
      {selectedEdge && (
        <div
          data-testid="er-edge-details"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/40 bg-primary/5 px-4 py-2.5 text-sm"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="default" className="font-mono text-xs">
              {selectedEdge.cardinality}
            </Badge>
            <span className="font-mono text-xs font-semibold text-foreground">
              {selectedEdgeSourceLabel}
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold text-foreground">
              {selectedEdgeTargetLabel}
            </span>
            <Badge variant="outline" className="text-[11px]">
              {t("builder.erDiagram.onDeleteLabel", { action: selectedEdge.onDelete })}
            </Badge>
            {selectedEdge.hasDomainFilter && (
              <Badge variant="secondary" className="text-[11px]">
                <Filter className="me-1 h-3 w-3" aria-hidden="true" />
                {t("builder.erDiagram.domainFilterBadge")}
              </Badge>
            )}
            {selectedEdge.isSelfLoop && (
              <Badge variant="secondary" className="text-[11px]">
                {t("builder.erDiagram.selfRelationBadge")}
              </Badge>
            )}
            {selectedEdge.isCrossApp && (
              <Badge variant="outline" className="text-[11px]">
                {t("builder.erDiagram.crossAppBadge")}
              </Badge>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => setSelectedEdgeId(null)}
            aria-label={t("builder.erDiagram.closeDetails")}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      )}

      {wizardParentModel && (
        <OneToManyWizardDialog
          open={wizardOpen}
          onOpenChange={setWizardOpen}
          parentModel={wizardParentModel}
          overviewApps={overviewApps}
          onCompleted={() => {
            void handleRelationCreated();
          }}
        />
      )}
    </div>
  );
}
