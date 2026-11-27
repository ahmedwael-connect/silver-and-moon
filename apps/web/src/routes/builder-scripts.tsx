import { SCRIPT_TRIGGERS, type ScriptDto, type ScriptTrigger } from "@erp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { type ReactElement, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { EmptyState } from "@/components/state/EmptyState";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { CreateScriptDialog } from "@/features/builder/scripts/CreateScriptDialog";
import { useMetaOverview } from "@/features/builder/useMetaOverview";
import { listScripts, updateScript } from "@/lib/api/scripts";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

function formatScriptRevision(rev: number): string {
  return `v${rev}`;
}

export function BuilderScriptsPage(): ReactElement {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const overviewQuery = useMetaOverview();

  const [appIdFilter, setAppIdFilter] = useState("");
  const [modelIdFilter, setModelIdFilter] = useState("");
  const [triggerFilter, setTriggerFilter] = useState<"" | ScriptTrigger>("");
  const [enabledFilter, setEnabledFilter] = useState<"" | "true" | "false">("");
  const [createOpen, setCreateOpen] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const queryParams = useMemo(
    () => ({
      ...(appIdFilter ? { appId: appIdFilter } : {}),
      ...(modelIdFilter ? { modelId: modelIdFilter } : {}),
      ...(triggerFilter ? { trigger: triggerFilter } : {}),
      ...(enabledFilter ? { enabled: enabledFilter === "true" } : {}),
      limit: 100,
      offset: 0,
    }),
    [appIdFilter, modelIdFilter, triggerFilter, enabledFilter],
  );

  const scriptsQuery = useQuery({
    queryKey: queryKeys.meta.scripts(queryParams),
    queryFn: ({ signal }) => listScripts(queryParams, signal),
  });

  const apps = overviewQuery.data?.apps ?? [];

  const appById = useMemo(() => new Map(apps.map((a) => [a.id, a])), [apps]);
  const modelById = useMemo(() => {
    const map = new Map<string, { label: string; apiName: string }>();
    for (const a of apps) {
      for (const m of a.models) {
        map.set(m.id, { label: m.label, apiName: m.apiName });
      }
    }
    return map;
  }, [apps]);

  const modelsForSelectedApp = useMemo(() => {
    if (!appIdFilter) {
      return apps.flatMap((a) => a.models);
    }
    return appById.get(appIdFilter)?.models ?? [];
  }, [apps, appIdFilter, appById]);

  const handleToggleEnabled = async (script: ScriptDto): Promise<void> => {
    setTogglingId(script.id);
    try {
      await updateScript(script.id, {
        baseRevision: script.revision,
        enabled: !script.enabled,
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.meta.scriptsAll() });
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? t(`errors.${err.code}`, { defaultValue: err.message })
          : t("errors.UNKNOWN");
      toast.error(msg);
    } finally {
      setTogglingId(null);
    }
  };

  if (overviewQuery.isPending || scriptsQuery.isPending) {
    return <PageLoading />;
  }
  if (overviewQuery.isError) {
    return <ErrorState error={overviewQuery.error} onRetry={() => void overviewQuery.refetch()} />;
  }
  if (scriptsQuery.isError) {
    return <ErrorState error={scriptsQuery.error} onRetry={() => void scriptsQuery.refetch()} />;
  }

  const scripts = scriptsQuery.data.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("builder.scripts.heading")}</h1>
          <p className="text-sm text-muted-foreground">{t("builder.scripts.subheading")}</p>
        </div>
        <Button type="button" onClick={() => setCreateOpen(true)} disabled={apps.length === 0}>
          <Plus className="me-2 h-4 w-4" aria-hidden="true" />
          {t("builder.scripts.newButton")}
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("builder.scripts.filtersTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="filter-script-app">{t("builder.scripts.fields.app")}</Label>
              <select
                id="filter-script-app"
                value={appIdFilter}
                onChange={(e) => {
                  setAppIdFilter(e.target.value);
                  setModelIdFilter("");
                }}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="">{t("builder.scripts.allApps")}</option>
                {apps.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="filter-script-model">{t("builder.scripts.fields.model")}</Label>
              <select
                id="filter-script-model"
                value={modelIdFilter}
                onChange={(e) => setModelIdFilter(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="">{t("builder.scripts.allModels")}</option>
                {modelsForSelectedApp.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="filter-script-trigger">{t("builder.scripts.fields.trigger")}</Label>
              <select
                id="filter-script-trigger"
                value={triggerFilter}
                onChange={(e) => setTriggerFilter(e.target.value as "" | ScriptTrigger)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="">{t("builder.scripts.allTriggers")}</option>
                {SCRIPT_TRIGGERS.map((tr) => (
                  <option key={tr} value={tr}>
                    {t(`builder.scripts.triggers.${tr}`)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="filter-script-enabled">{t("builder.scripts.fields.status")}</Label>
              <select
                id="filter-script-enabled"
                value={enabledFilter}
                onChange={(e) => setEnabledFilter(e.target.value as "" | "true" | "false")}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="">{t("builder.scripts.allStatuses")}</option>
                <option value="true">{t("builder.scripts.enabledBadge")}</option>
                <option value="false">{t("builder.scripts.disabledBadge")}</option>
              </select>
            </div>
          </div>
        </CardContent>
      </Card>

      {scripts.length === 0 ? (
        <EmptyState
          title={t("builder.scripts.emptyTitle")}
          description={t("builder.scripts.emptyDescription")}
        />
      ) : (
        <div className="overflow-x-auto rounded-md border border-border bg-card">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 text-start font-medium">
                  {t("builder.scripts.fields.label")}
                </th>
                <th className="px-4 py-2.5 text-start font-medium">
                  {t("builder.scripts.fields.app")}
                </th>
                <th className="px-4 py-2.5 text-start font-medium">
                  {t("builder.scripts.fields.model")}
                </th>
                <th className="px-4 py-2.5 text-start font-medium">
                  {t("builder.scripts.fields.trigger")}
                </th>
                <th className="px-4 py-2.5 text-start font-medium">
                  {t("builder.scripts.fields.revision")}
                </th>
                <th className="px-4 py-2.5 text-start font-medium">
                  {t("builder.scripts.fields.status")}
                </th>
                <th className="px-4 py-2.5 text-end font-medium">{t("common.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {scripts.map((script) => {
                const appInfo = appById.get(script.appId);
                const modelInfo = script.modelId ? modelById.get(script.modelId) : undefined;
                return (
                  <tr key={script.id} className="hover:bg-muted/20">
                    <td className="px-4 py-3">
                      <Link
                        to={`/builder/scripts/${script.id}`}
                        className="font-medium text-primary hover:underline"
                      >
                        {script.label}
                      </Link>
                      <div dir="ltr" className="font-mono text-xs text-muted-foreground">
                        {script.name}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-sm">{appInfo?.label ?? script.appId}</td>
                    <td className="px-4 py-3 text-sm">
                      {modelInfo ? modelInfo.label : t("builder.scripts.noModel")}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="secondary">
                        {t(`builder.scripts.triggers.${script.trigger}`)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">
                      {formatScriptRevision(script.revision)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={script.enabled ? "default" : "outline"}>
                        {script.enabled
                          ? t("builder.scripts.enabledBadge")
                          : t("builder.scripts.disabledBadge")}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-end">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={togglingId === script.id}
                          onClick={() => void handleToggleEnabled(script)}
                        >
                          {script.enabled
                            ? t("builder.scripts.disableAction")
                            : t("builder.scripts.enableAction")}
                        </Button>
                        <Button asChild size="sm" variant="secondary">
                          <Link to={`/builder/scripts/${script.id}`}>
                            {t("builder.scripts.openEditor")}
                          </Link>
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <CreateScriptDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        apps={apps}
        {...(appIdFilter ? { defaultAppId: appIdFilter } : {})}
        {...(modelIdFilter ? { defaultModelId: modelIdFilter } : {})}
        onCreated={(created) => {
          void queryClient.invalidateQueries({ queryKey: queryKeys.meta.scriptsAll() });
          void navigate(`/builder/scripts/${created.id}`);
        }}
      />
    </div>
  );
}
