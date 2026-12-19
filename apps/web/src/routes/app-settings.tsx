import type { ResolvedSettingDto } from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw, Save, Settings } from "lucide-react";
import { type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { toast } from "sonner";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCompany } from "@/features/companies/CompanyContext";
import { fetchAppSettings, updateAppSettingsValues } from "@/lib/api/app-settings";

function serializeDraftValue(setting: ResolvedSettingDto): string | boolean {
  if (setting.fieldType === "boolean") {
    return Boolean(setting.value);
  }
  if (setting.fieldType === "json") {
    if (setting.value === null || setting.value === undefined) return "";
    return typeof setting.value === "string"
      ? setting.value
      : JSON.stringify(setting.value, null, 2);
  }
  if (setting.value === null || setting.value === undefined) return "";
  return String(setting.value);
}

function parseDraftValue(
  setting: ResolvedSettingDto,
  raw: string | boolean,
): { ok: true; value: unknown } | { ok: false; error: string } {
  if (setting.fieldType === "boolean") {
    return { ok: true, value: Boolean(raw) };
  }
  const str = String(raw);
  if (setting.fieldType === "number") {
    if (str.trim() === "") return { ok: true, value: null };
    const n = Number(str);
    if (!Number.isFinite(n)) {
      return { ok: false, error: "Invalid number" };
    }
    return { ok: true, value: n };
  }
  if (setting.fieldType === "json") {
    if (str.trim() === "") return { ok: true, value: null };
    try {
      return { ok: true, value: JSON.parse(str) as unknown };
    } catch {
      return { ok: false, error: "Invalid JSON" };
    }
  }
  return { ok: true, value: str };
}

export function AppSettingsPage(): ReactElement {
  const { t, i18n } = useTranslation();
  const { app = "" } = useParams();
  const { company } = useCompany();
  const queryClient = useQueryClient();
  const language = i18n.language ?? "en";

  const [scope, setScope] = useState<"company" | "global">("company");
  const [drafts, setDrafts] = useState<Record<string, string | boolean>>({});

  const settingsQuery = useQuery({
    queryKey: ["app-settings", company.id, app],
    queryFn: ({ signal }) => fetchAppSettings(app, company.id, signal),
    enabled: Boolean(app),
  });

  useEffect(() => {
    if (!settingsQuery.data) return;
    const next: Record<string, string | boolean> = {};
    for (const s of settingsQuery.data.appSettings) {
      next[s.id] = serializeDraftValue(s);
    }
    for (const group of settingsQuery.data.modelSettings) {
      for (const s of group.settings) {
        next[s.id] = serializeDraftValue(s);
      }
    }
    setDrafts(next);
  }, [settingsQuery.data]);

  const saveMutation = useMutation({
    mutationFn: (payload: {
      scope?: "company" | "global";
      values: Array<{ definitionId: string; value?: unknown; reset?: boolean }>;
    }) =>
      updateAppSettingsValues(
        app,
        { scope: payload.scope ?? scope, values: payload.values },
        company.id,
      ),
    onSuccess: (updated) => {
      queryClient.setQueryData(["app-settings", company.id, app], updated);
      toast.success(t("appSettings.savedToast"));
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : t("common.error"));
    },
  });

  if (settingsQuery.isPending) {
    return <PageLoading />;
  }

  if (settingsQuery.isError || !settingsQuery.data) {
    return (
      <ErrorState
        error={settingsQuery.error}
        onRetry={() => {
          void settingsQuery.refetch();
        }}
      />
    );
  }

  const data = settingsQuery.data;
  const pageHeading = `${data.appLabel} — ${t("appSettings.pageTitle")}`;
  const allSettings: ResolvedSettingDto[] = [
    ...data.appSettings,
    ...data.modelSettings.flatMap((g) => g.settings),
  ];

  const handleSaveAll = (): void => {
    const values: Array<{ definitionId: string; value: unknown }> = [];
    for (const s of allSettings) {
      const initialRaw = serializeDraftValue(s);
      const raw = drafts[s.id] ?? initialRaw;
      if (raw === initialRaw) {
        continue;
      }
      const parsed = parseDraftValue(s, raw);
      if (!parsed.ok) {
        toast.error(`${s.label}: ${parsed.error}`);
        return;
      }
      values.push({ definitionId: s.id, value: parsed.value });
    }
    if (values.length > 0) {
      saveMutation.mutate({ values });
    }
  };

  const renderSettingRow = (s: ResolvedSettingDto): ReactElement => {
    const displayLabel =
      language.startsWith("ar") && s.labelAr && s.labelAr.trim().length > 0 ? s.labelAr : s.label;
    const draft = drafts[s.id] ?? serializeDraftValue(s);
    const inputId = `setting-input-${s.id}`;

    return (
      <div
        key={s.id}
        data-testid={`app-setting-row-${s.key}`}
        className="flex flex-col gap-2 rounded-lg border border-border p-4 sm:flex-row sm:items-start sm:justify-between"
      >
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Label htmlFor={inputId} className="text-sm font-medium">
              {displayLabel}
            </Label>
            <Badge variant="outline" className="font-mono text-xs">
              {s.key}
            </Badge>
            {s.isOverridden && (
              <Badge variant="secondary" className="text-xs">
                {s.resolvedScope === "company"
                  ? t("appSettings.scopeCompany")
                  : t("appSettings.scopeGlobal")}
              </Badge>
            )}
          </div>
          {s.description && <p className="text-xs text-muted-foreground">{s.description}</p>}
        </div>

        <div className="flex items-center gap-2 sm:min-w-[260px] sm:justify-end">
          {s.fieldType === "boolean" && (
            <input
              id={inputId}
              type="checkbox"
              data-testid={`app-setting-control-${s.key}`}
              disabled={!data.canEdit}
              checked={Boolean(draft)}
              onChange={(e) => {
                setDrafts((prev) => ({ ...prev, [s.id]: e.target.checked }));
              }}
              className="h-4 w-4 rounded border-border accent-primary"
            />
          )}

          {s.fieldType === "number" && (
            <Input
              id={inputId}
              type="number"
              data-testid={`app-setting-control-${s.key}`}
              disabled={!data.canEdit}
              value={String(draft)}
              onChange={(e) => {
                setDrafts((prev) => ({ ...prev, [s.id]: e.target.value }));
              }}
              className="w-full sm:w-56"
            />
          )}

          {s.fieldType === "text" && (
            <Input
              id={inputId}
              type="text"
              data-testid={`app-setting-control-${s.key}`}
              disabled={!data.canEdit}
              value={String(draft)}
              onChange={(e) => {
                setDrafts((prev) => ({ ...prev, [s.id]: e.target.value }));
              }}
              className="w-full sm:w-56"
            />
          )}

          {s.fieldType === "select" && (
            <select
              id={inputId}
              data-testid={`app-setting-control-${s.key}`}
              disabled={!data.canEdit}
              value={String(draft)}
              onChange={(e) => {
                setDrafts((prev) => ({ ...prev, [s.id]: e.target.value }));
              }}
              className="h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-56"
            >
              {s.options.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {language.startsWith("ar") && opt.labelAr ? opt.labelAr : opt.label}
                </option>
              ))}
            </select>
          )}

          {s.fieldType === "json" && (
            <textarea
              id={inputId}
              data-testid={`app-setting-control-${s.key}`}
              disabled={!data.canEdit}
              rows={3}
              value={String(draft)}
              onChange={(e) => {
                setDrafts((prev) => ({ ...prev, [s.id]: e.target.value }));
              }}
              className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-64"
            />
          )}

          {data.canEdit && s.isOverridden && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-testid={`app-setting-reset-${s.key}`}
              title={t("appSettings.resetToDefault")}
              aria-label={t("appSettings.resetToDefault")}
              disabled={saveMutation.isPending}
              onClick={() => {
                saveMutation.mutate({
                  scope: s.resolvedScope === "global" ? "global" : "company",
                  values: [{ definitionId: s.id, reset: true }],
                });
              }}
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6" data-testid="app-settings-page">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Settings className="h-6 w-6 text-primary" aria-hidden="true" />
          <div>
            <h1 className="text-xl font-semibold text-foreground">{pageHeading}</h1>
            <p className="text-sm text-muted-foreground">{t("appSettings.pageSubtitle")}</p>
          </div>
        </div>

        {data.canEdit && (
          <div className="flex items-center gap-2">
            <select
              aria-label={t("appSettings.scopeLabel")}
              data-testid="app-settings-scope-select"
              value={scope}
              onChange={(e) => setScope(e.target.value === "global" ? "global" : "company")}
              className="h-9 rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground"
            >
              <option value="company">{t("appSettings.scopeCompany")}</option>
              <option value="global">{t("appSettings.scopeGlobal")}</option>
            </select>
            <Button
              type="button"
              data-testid="app-settings-save-btn"
              disabled={saveMutation.isPending || allSettings.length === 0}
              onClick={handleSaveAll}
            >
              <Save className="me-1.5 h-4 w-4" aria-hidden="true" />
              <span>{t("common.save")}</span>
            </Button>
          </div>
        )}
      </div>

      {!data.canEdit && (
        <div
          role="status"
          data-testid="app-settings-readonly-banner"
          className="rounded-md border border-border bg-muted/50 px-4 py-3 text-sm text-muted-foreground"
        >
          {t("appSettings.readOnlyBanner")}
        </div>
      )}

      {data.appSettings.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t("appSettings.appSectionTitle")}</CardTitle>
            <CardDescription>{t("appSettings.appSectionDesc")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">{data.appSettings.map(renderSettingRow)}</CardContent>
        </Card>
      )}

      {data.modelSettings.map((group) => (
        <Card key={group.modelId} data-testid={`app-settings-model-group-${group.modelApiName}`}>
          <CardHeader>
            <CardTitle>{group.modelLabel}</CardTitle>
            <CardDescription>{t("appSettings.modelSectionDesc")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">{group.settings.map(renderSettingRow)}</CardContent>
        </Card>
      ))}

      {allSettings.length === 0 && (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            {t("appSettings.emptyState")}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
