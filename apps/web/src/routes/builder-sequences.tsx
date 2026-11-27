import { type SequenceDto, formatSequenceValue } from "@erp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { type ReactElement, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { EmptyState } from "@/components/state/EmptyState";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { formatOptionLabel } from "@/features/builder/automation/automation-helpers";
import { SequenceEditorDialog } from "@/features/builder/sequences/SequenceEditorDialog";
import { useMetaOverview } from "@/features/builder/useMetaOverview";
import { deleteSequence, listSequences, updateSequence } from "@/lib/api/sequences";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

export function BuilderSequencesPage(): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const overviewQuery = useMetaOverview();

  const [appIdFilter, setAppIdFilter] = useState("");
  const [enabledFilter, setEnabledFilter] = useState<"" | "true" | "false">("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSeq, setEditingSeq] = useState<SequenceDto | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingSeq, setDeletingSeq] = useState<SequenceDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  const queryParams = useMemo(
    () => ({
      ...(appIdFilter ? { appId: appIdFilter } : {}),
      ...(enabledFilter ? { enabled: enabledFilter === "true" } : {}),
      limit: 100,
      offset: 0,
    }),
    [appIdFilter, enabledFilter],
  );

  const sequencesQuery = useQuery({
    queryKey: queryKeys.meta.sequences(queryParams),
    queryFn: ({ signal }) => listSequences(queryParams, signal),
  });

  const apps = overviewQuery.data?.apps ?? [];
  const appById = useMemo(() => new Map(apps.map((a) => [a.id, a])), [apps]);

  const invalidateSequences = (): void => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.meta.sequencesAll() });
  };

  const handleToggleEnabled = async (seq: SequenceDto): Promise<void> => {
    setTogglingId(seq.id);
    try {
      await updateSequence(seq.id, {
        baseRevision: seq.revision,
        enabled: !seq.enabled,
      });
      invalidateSequences();
      toast.success(t("builder.sequences.updatedToast"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.unexpectedError"));
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async (): Promise<void> => {
    if (!deletingSeq) return;
    setDeleting(true);
    try {
      await deleteSequence(deletingSeq.id);
      invalidateSequences();
      toast.success(t("builder.sequences.deletedToast"));
      setDeletingSeq(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.unexpectedError"));
    } finally {
      setDeleting(false);
    }
  };

  const sequences = sequencesQuery.data?.data ?? [];

  return (
    <div className="space-y-6" data-testid="builder-sequences-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("builder.sequences.heading")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("builder.sequences.subtitle")}</p>
        </div>
        <Button
          type="button"
          data-testid="new-sequence-btn"
          onClick={() => {
            setEditingSeq(null);
            setEditorOpen(true);
          }}
          disabled={apps.length === 0}
        >
          <Plus className="me-1.5 h-4 w-4" aria-hidden="true" />
          <span>{t("builder.sequences.newButton")}</span>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("builder.sequences.filtersHeading")}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sequences-filter-app">{t("builder.sequences.fields.app")}</Label>
              <select
                id="sequences-filter-app"
                value={appIdFilter}
                onChange={(e) => setAppIdFilter(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">{t("builder.sequences.allAppsOption")}</option>
                {apps.map((a) => (
                  <option key={a.id} value={a.id}>
                    {formatOptionLabel(a.label, a.apiName)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sequences-filter-enabled">
                {t("builder.sequences.fields.status")}
              </Label>
              <select
                id="sequences-filter-enabled"
                value={enabledFilter}
                onChange={(e) => setEnabledFilter(e.target.value as "" | "true" | "false")}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">{t("builder.sequences.allStatusesOption")}</option>
                <option value="true">{t("builder.sequences.enabled")}</option>
                <option value="false">{t("builder.sequences.disabled")}</option>
              </select>
            </div>
          </div>
        </CardContent>
      </Card>

      {sequencesQuery.isPending && <PageLoading />}
      {sequencesQuery.isError && (
        <ErrorState error={sequencesQuery.error} onRetry={() => void sequencesQuery.refetch()} />
      )}
      {sequencesQuery.data && sequences.length === 0 && (
        <EmptyState
          title={t("builder.sequences.emptyTitle")}
          description={t("builder.sequences.emptyDescription")}
        />
      )}
      {sequencesQuery.data && sequences.length > 0 && (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/40 text-start">
                  <tr>
                    <th className="px-4 py-3 text-start font-medium">
                      {t("builder.sequences.fields.label")}
                    </th>
                    <th className="px-4 py-3 text-start font-medium">
                      {t("builder.sequences.fields.name")}
                    </th>
                    <th className="px-4 py-3 text-start font-medium">
                      {t("builder.sequences.fields.app")}
                    </th>
                    <th className="px-4 py-3 text-start font-medium">
                      {t("builder.sequences.previewLabel")}
                    </th>
                    <th className="px-4 py-3 text-start font-medium">
                      {t("builder.sequences.fields.resetPeriod")}
                    </th>
                    <th className="px-4 py-3 text-start font-medium">
                      {t("builder.sequences.fields.status")}
                    </th>
                    <th className="px-4 py-3 text-end font-medium">{t("common.actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {sequences.map((seq) => {
                    const parentApp = appById.get(seq.appId);
                    const preview = formatSequenceValue(
                      { prefix: seq.prefix, suffix: seq.suffix, padding: seq.padding },
                      seq.startValue,
                    );
                    return (
                      <tr key={seq.id} data-testid={`sequence-row-${seq.name}`}>
                        <td className="px-4 py-3 font-medium">{seq.label}</td>
                        <td className="px-4 py-3 font-mono text-xs" dir="ltr">
                          {seq.name}
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {parentApp ? parentApp.label : seq.appId}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs" dir="ltr">
                          {preview}
                        </td>
                        <td className="px-4 py-3">
                          {t(`builder.sequences.resetPeriods.${seq.resetPeriod}`)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={seq.enabled ? "default" : "secondary"}>
                            {seq.enabled
                              ? t("builder.sequences.enabled")
                              : t("builder.sequences.disabled")}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setEditingSeq(seq);
                                setEditorOpen(true);
                              }}
                              data-testid={`edit-sequence-${seq.name}`}
                            >
                              <Pencil className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                              <span>{t("common.edit")}</span>
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={togglingId === seq.id}
                              onClick={() => void handleToggleEnabled(seq)}
                              data-testid={`toggle-sequence-${seq.name}`}
                            >
                              {seq.enabled
                                ? t("builder.sequences.disable")
                                : t("builder.sequences.enable")}
                            </Button>
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              onClick={() => setDeletingSeq(seq)}
                              aria-label={t("builder.sequences.deleteAria", { name: seq.label })}
                              data-testid={`delete-sequence-${seq.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      <SequenceEditorDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        sequence={editingSeq}
        apps={apps}
        defaultAppId={appIdFilter || apps[0]?.id}
        onSaved={invalidateSequences}
      />

      <Dialog open={deletingSeq !== null} onOpenChange={(o) => !o && setDeletingSeq(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("builder.sequences.deleteTitle")}</DialogTitle>
            <DialogDescription>
              {t("builder.sequences.deleteDescription", { name: deletingSeq?.label ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeletingSeq(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
              data-testid="confirm-delete-sequence-btn"
            >
              {deleting ? t("common.deleting") : t("common.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
