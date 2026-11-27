import { useQuery } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { lazy, type ReactElement, Suspense, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { listScriptVersions } from "@/lib/api/scripts";
import { queryKeys } from "@/lib/query-keys";

const LazyMonacoDiffViewer = lazy(() => import("./MonacoDiffViewer"));

export interface ScriptVersionsPanelProps {
  scriptId: string;
  currentSourceTs: string;
  onLoadIntoEditor: (sourceTs: string) => void;
}

export function ScriptVersionsPanel({
  scriptId,
  currentSourceTs,
  onLoadIntoEditor,
}: ScriptVersionsPanelProps): ReactElement {
  const { t } = useTranslation();

  const versionsQuery = useQuery({
    queryKey: queryKeys.meta.scriptVersions(scriptId),
    queryFn: ({ signal }) => listScriptVersions(scriptId, signal),
  });

  const versions = versionsQuery.data?.data ?? [];
  const [baseRevision, setBaseRevision] = useState<string>("");
  const [targetRevision, setTargetRevision] = useState<string>("current");

  useEffect(() => {
    if (versions.length > 0 && !baseRevision) {
      const oldestOrPrev = versions.length > 1 ? versions[1] : versions[0];
      if (oldestOrPrev) {
        setBaseRevision(String(oldestOrPrev.revision));
      }
    }
  }, [versions, baseRevision]);

  if (versionsQuery.isPending) {
    return <PageLoading />;
  }
  if (versionsQuery.isError) {
    return <ErrorState error={versionsQuery.error} onRetry={() => void versionsQuery.refetch()} />;
  }
  if (versions.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("builder.scripts.versions.empty")}</p>;
  }

  const selectedBase =
    versions.find((v) => String(v.revision) === baseRevision) ?? versions[versions.length - 1];
  const selectedTarget =
    targetRevision === "current"
      ? null
      : (versions.find((v) => String(v.revision) === targetRevision) ?? versions[0]);

  const originalCode = selectedBase?.sourceTs ?? "";
  const modifiedCode =
    targetRevision === "current" ? currentSourceTs : (selectedTarget?.sourceTs ?? "");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="version-base-select">{t("builder.scripts.versions.baseLabel")}</Label>
            <select
              id="version-base-select"
              value={selectedBase ? String(selectedBase.revision) : ""}
              onChange={(e) => setBaseRevision(e.target.value)}
              className="flex h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              {versions.map((v) => (
                <option key={v.id} value={String(v.revision)}>
                  {t("builder.scripts.versions.revisionOption", {
                    rev: v.revision,
                    date: new Date(v.createdAt).toLocaleString(),
                  })}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="version-target-select">
              {t("builder.scripts.versions.targetLabel")}
            </Label>
            <select
              id="version-target-select"
              value={targetRevision}
              onChange={(e) => setTargetRevision(e.target.value)}
              className="flex h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <option value="current">{t("builder.scripts.versions.currentEditor")}</option>
              {versions.map((v) => (
                <option key={v.id} value={String(v.revision)}>
                  {t("builder.scripts.versions.revisionOption", {
                    rev: v.revision,
                    date: new Date(v.createdAt).toLocaleString(),
                  })}
                </option>
              ))}
            </select>
          </div>
        </div>

        {selectedBase && (
          <Button
            type="button"
            variant="outline"
            onClick={() => onLoadIntoEditor(selectedBase.sourceTs)}
          >
            <RotateCcw className="me-2 h-4 w-4" aria-hidden="true" />
            {t("builder.scripts.versions.loadIntoEditor")}
          </Button>
        )}
      </div>

      <Suspense
        fallback={
          <div className="flex h-[340px] items-center justify-center rounded-md border border-border text-sm text-muted-foreground">
            {t("builder.scripts.editorLoading")}
          </div>
        }
      >
        <LazyMonacoDiffViewer original={originalCode} modified={modifiedCode} />
      </Suspense>
    </div>
  );
}
