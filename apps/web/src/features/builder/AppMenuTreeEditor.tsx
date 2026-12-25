import {
  APP_MENU_KINDS,
  type AppMenuKind,
  MAX_APP_MENU_DEPTH,
  type OverviewModelDto,
  type ReplaceAppMenuNodeInput,
  validateAppMenuNodes,
} from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, FolderTree, Plus, Save, Trash2 } from "lucide-react";
import { type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/features/auth/AuthContext";
import { listDashboards } from "@/lib/api/analytics";
import { fetchAppMenus, replaceAppMenus } from "@/lib/api/app-menus";
import { listCustomViews } from "@/lib/api/custom-views";

export function computeMenuNodeDepth(
  nodes: readonly ReplaceAppMenuNodeInput[],
  nodeId: string,
): number {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let depth = 0;
  let cur = byId.get(nodeId);
  const seen = new Set<string>();
  while (cur) {
    if (seen.has(cur.id)) return MAX_APP_MENU_DEPTH + 1;
    seen.add(cur.id);
    depth += 1;
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return depth;
}

export interface AppMenuTreeEditorProps {
  appId: string;
  appApiName?: string;
  models: readonly OverviewModelDto[];
}

export function AppMenuTreeEditor({
  appId,
  appApiName,
  models,
}: AppMenuTreeEditorProps): ReactElement {
  const { t } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const defaultCompanyCode =
    user?.companies?.find((c) => c.isDefault)?.code ?? user?.companies?.[0]?.code ?? "MAIN";

  const [nodes, setNodes] = useState<ReplaceAppMenuNodeInput[]>([]);
  const [kind, setKind] = useState<AppMenuKind>("folder");
  const [parentId, setParentId] = useState<string>("");
  const [label, setLabel] = useState("");
  const [labelAr, setLabelAr] = useState("");
  const [modelId, setModelId] = useState("");
  const [dashboardId, setDashboardId] = useState("");
  const [targetUrl, setTargetUrl] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const menusQuery = useQuery({
    queryKey: ["builder", "app-menus", appId],
    queryFn: ({ signal }) => fetchAppMenus(appId, signal),
  });

  const dashboardsQuery = useQuery({
    queryKey: ["builder", "dashboards"],
    queryFn: () => listDashboards(),
  });

  const customViewsQuery = useQuery({
    queryKey: ["builder", "custom-views", appId],
    queryFn: ({ signal }) => listCustomViews(appId, signal),
    enabled: Boolean(appApiName),
  });

  useEffect(() => {
    if (!menusQuery.data) return;
    setNodes(
      menusQuery.data.nodes.map((n) => ({
        id: n.id,
        parentId: n.parentId,
        kind: n.kind,
        label: n.label,
        labelAr: n.labelAr ?? null,
        icon: n.icon ?? null,
        modelId: n.modelId ?? null,
        dashboardId: n.dashboardId ?? null,
        targetUrl: n.targetUrl ?? null,
        sequence: n.sequence,
      })),
    );
  }, [menusQuery.data]);

  const saveMutation = useMutation({
    mutationFn: (nextNodes: ReplaceAppMenuNodeInput[]) =>
      replaceAppMenus(appId, { nodes: nextNodes }),
    onSuccess: (res) => {
      queryClient.setQueryData(["builder", "app-menus", appId], res);
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      toast.success(t("builderMenus.savedToast"));
      setFormError(null);
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : t("common.error");
      setFormError(msg);
      toast.error(msg);
    },
  });

  const folderOptions = nodes.filter(
    (n) => n.kind === "folder" && computeMenuNodeDepth(nodes, n.id) < MAX_APP_MENU_DEPTH,
  );

  const handleAddNode = (): void => {
    const trimmedLabel = label.trim();
    if (!trimmedLabel) {
      setFormError(t("builderMenus.labelRequired"));
      return;
    }

    const id = `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nextNode: ReplaceAppMenuNodeInput = {
      id,
      parentId: parentId || null,
      kind,
      label: trimmedLabel,
      labelAr: labelAr.trim() || null,
      modelId: kind === "model" ? modelId || null : null,
      dashboardId: kind === "dashboard" ? dashboardId || null : null,
      targetUrl: kind === "link" ? targetUrl.trim() || null : null,
      sequence: nodes.length,
    };

    const candidate = [...nodes, nextNode];
    const validationErr = validateAppMenuNodes(candidate);
    if (validationErr) {
      setFormError(validationErr.message);
      return;
    }

    setNodes(candidate);
    setLabel("");
    setLabelAr("");
    setTargetUrl("");
    setFormError(null);
  };

  const handleRemoveNode = (nodeId: string): void => {
    // Also remove descendants
    const toRemove = new Set<string>([nodeId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const n of nodes) {
        if (n.parentId && toRemove.has(n.parentId) && !toRemove.has(n.id)) {
          toRemove.add(n.id);
          changed = true;
        }
      }
    }
    setNodes((prev) =>
      prev.filter((n) => !toRemove.has(n.id)).map((n, idx) => ({ ...n, sequence: idx })),
    );
  };

  const handleMove = (index: number, delta: -1 | 1): void => {
    const target = index + delta;
    if (target < 0 || target >= nodes.length) return;
    const copy = [...nodes];
    const [moved] = copy.splice(index, 1);
    if (moved) {
      copy.splice(target, 0, moved);
    }
    setNodes(copy.map((n, idx) => ({ ...n, sequence: idx })));
  };

  const handleSave = (): void => {
    const validationErr = validateAppMenuNodes(nodes);
    if (validationErr) {
      setFormError(validationErr.message);
      return;
    }
    saveMutation.mutate(nodes);
  };

  return (
    <Card data-testid="app-menu-tree-editor">
      <CardHeader className="flex flex-row items-center justify-between gap-4">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2">
            <FolderTree className="h-5 w-5 text-primary" aria-hidden="true" />
            <span>{t("builderMenus.title")}</span>
          </CardTitle>
          <CardDescription>{t("builderMenus.description")}</CardDescription>
        </div>
        <Button
          type="button"
          size="sm"
          data-testid="builder-menus-save-btn"
          disabled={saveMutation.isPending}
          onClick={handleSave}
        >
          <Save className="me-1.5 h-4 w-4" aria-hidden="true" />
          <span>{t("common.save")}</span>
        </Button>
      </CardHeader>

      <CardContent className="space-y-4">
        {formError && (
          <p
            role="alert"
            data-testid="builder-menus-error"
            className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {formError}
          </p>
        )}

        <div className="grid gap-3 rounded-lg border border-border bg-muted/30 p-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="menu-node-kind">{t("builderMenus.kindLabel")}</Label>
            <select
              id="menu-node-kind"
              data-testid="builder-menus-kind-select"
              value={kind}
              onChange={(e) => setKind(e.target.value as AppMenuKind)}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {APP_MENU_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`builderMenus.kind.${k}`)}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="menu-node-parent">{t("builderMenus.parentLabel")}</Label>
            <select
              id="menu-node-parent"
              data-testid="builder-menus-parent-select"
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">{t("builderMenus.rootParent")}</option>
              {folderOptions.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="menu-node-label">{t("builderMenus.labelEn")}</Label>
            <Input
              id="menu-node-label"
              data-testid="builder-menus-label-input"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="menu-node-label-ar">{t("builderMenus.labelAr")}</Label>
            <Input
              id="menu-node-label-ar"
              data-testid="builder-menus-label-ar-input"
              value={labelAr}
              onChange={(e) => setLabelAr(e.target.value)}
            />
          </div>

          {kind === "model" && (
            <div className="space-y-1">
              <Label htmlFor="menu-node-model">{t("builderMenus.modelLabel")}</Label>
              <select
                id="menu-node-model"
                data-testid="builder-menus-model-select"
                value={modelId}
                onChange={(e) => setModelId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">{t("builderMenus.selectModel")}</option>
                {models.map((m) => {
                  const optionText = `${m.label} (${m.apiName})`;
                  return (
                    <option key={m.id} value={m.id}>
                      {optionText}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          {kind === "dashboard" && (
            <div className="space-y-1">
              <Label htmlFor="menu-node-dashboard">{t("builderMenus.dashboardLabel")}</Label>
              <select
                id="menu-node-dashboard"
                data-testid="builder-menus-dashboard-select"
                value={dashboardId}
                onChange={(e) => setDashboardId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">{t("builderMenus.selectDashboard")}</option>
                {(dashboardsQuery.data?.dashboards ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {kind === "link" && (
            <div className="space-y-1">
              <Label htmlFor="menu-node-url">{t("builderMenus.urlLabel")}</Label>
              <Input
                id="menu-node-url"
                data-testid="builder-menus-url-input"
                value={targetUrl}
                onChange={(e) => setTargetUrl(e.target.value)}
              />
            </div>
          )}

          {appApiName && (customViewsQuery.data?.length ?? 0) > 0 && (
            <div className="space-y-1">
              <Label htmlFor="menu-node-custom-view">
                {t("builderMenus.customViewShortcutLabel")}
              </Label>
              <select
                id="menu-node-custom-view"
                data-testid="builder-menus-custom-view-shortcut"
                defaultValue=""
                onChange={(e) => {
                  const chosen = customViewsQuery.data?.find((cv) => cv.apiName === e.target.value);
                  if (!chosen) return;
                  setKind("link");
                  setLabel(chosen.label);
                  setTargetUrl(
                    `/c/${encodeURIComponent(defaultCompanyCode)}/apps/${encodeURIComponent(appApiName)}/views/${encodeURIComponent(chosen.apiName)}`,
                  );
                  e.target.value = "";
                }}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">{t("builderMenus.selectCustomView")}</option>
                {(customViewsQuery.data ?? []).map((cv) => (
                  <option key={cv.id} value={cv.apiName}>
                    {cv.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-end">
            <Button
              type="button"
              variant="secondary"
              data-testid="builder-menus-add-btn"
              onClick={handleAddNode}
            >
              <Plus className="me-1.5 h-4 w-4" aria-hidden="true" />
              <span>{t("builderMenus.addItem")}</span>
            </Button>
          </div>
        </div>

        {nodes.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("builderMenus.emptyFallbackHint")}</p>
        ) : (
          <ul className="space-y-2" data-testid="builder-menus-list">
            {nodes.map((node, index) => {
              const depth = computeMenuNodeDepth(nodes, node.id);
              const indentPx = (depth - 1) * 20;
              const arLabelText = node.labelAr ? `(${node.labelAr})` : null;
              return (
                <li
                  key={node.id}
                  style={{ marginInlineStart: `${indentPx}px` }}
                  className="flex items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Badge variant="outline" className="text-xs">
                      {t(`builderMenus.kind.${node.kind}`)}
                    </Badge>
                    <span className="truncate text-sm font-medium">{node.label}</span>
                    {arLabelText && (
                      <span className="truncate text-xs text-muted-foreground">{arLabelText}</span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t("builderMenus.moveUp")}
                      disabled={index === 0}
                      onClick={() => handleMove(index, -1)}
                    >
                      <ArrowUp className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t("builderMenus.moveDown")}
                      disabled={index === nodes.length - 1}
                      onClick={() => handleMove(index, 1)}
                    >
                      <ArrowDown className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t("common.delete")}
                      onClick={() => handleRemoveNode(node.id)}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
