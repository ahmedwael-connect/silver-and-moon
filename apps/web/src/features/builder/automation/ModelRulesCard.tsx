import type { FieldDto, RuleDto } from "@erp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Scale, Trash2 } from "lucide-react";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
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
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { deleteRule, listRules, updateRule } from "@/lib/api/rules";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";
import { formatRuleSummary } from "./automation-helpers";
import { RuleEditorDialog } from "./RuleEditorDialog";

export interface ModelRulesCardProps {
  modelId: string;
  fields: ReadonlyArray<FieldDto>;
}

export function ModelRulesCard({ modelId, fields }: ModelRulesCardProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<RuleDto | null>(null);
  const [deletingRule, setDeletingRule] = useState<RuleDto | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const rulesQuery = useQuery({
    queryKey: queryKeys.meta.rules({ modelId }),
    queryFn: ({ signal }) => listRules({ modelId, limit: 50, offset: 0 }, signal),
  });

  const invalidateRulesAndCatalog = (): void => {
    clearCatalogEtagCache();
    void queryClient.invalidateQueries({ queryKey: queryKeys.meta.rulesAll() });
    void queryClient.invalidateQueries({ queryKey: ["catalog"] });
  };

  const handleToggleEnabled = async (rule: RuleDto): Promise<void> => {
    setBusyId(rule.id);
    try {
      await updateRule(rule.id, {
        baseRevision: rule.revision,
        enabled: !rule.enabled,
      });
      invalidateRulesAndCatalog();
      toast.success(t("builder.rules.updatedToast"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.unexpectedError"));
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async (): Promise<void> => {
    if (!deletingRule) return;
    setBusyId(deletingRule.id);
    try {
      await deleteRule(deletingRule.id);
      invalidateRulesAndCatalog();
      toast.success(t("builder.rules.deletedToast"));
      setDeletingRule(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.unexpectedError"));
    } finally {
      setBusyId(null);
    }
  };

  const rules = rulesQuery.data?.data ?? [];

  return (
    <Card data-testid="model-rules-card">
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Scale className="h-4 w-4" aria-hidden="true" />
          <span>{t("builder.rules.modelCardTitle")}</span>
        </CardTitle>
        <Button
          type="button"
          size="sm"
          variant="outline"
          data-testid="new-rule-btn"
          onClick={() => {
            setEditingRule(null);
            setEditorOpen(true);
          }}
        >
          <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
          <span>{t("builder.rules.newButton")}</span>
        </Button>
      </CardHeader>
      <CardContent>
        {rulesQuery.isPending ? (
          <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
        ) : rules.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("builder.rules.modelCardEmpty")}</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {rules.map((r) => (
              <li
                key={r.id}
                data-testid={`rule-row-${r.name}`}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{r.label}</span>
                    <Badge variant="secondary">{t(`builder.rules.kinds.${r.kind}`)}</Badge>
                    {r.targetField && (
                      <Badge variant="outline" dir="ltr" className="font-mono text-xs">
                        {r.targetField}
                      </Badge>
                    )}
                  </div>
                  <div dir="ltr" className="font-mono text-xs text-muted-foreground">
                    {formatRuleSummary(r.name, r.expression)}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={r.enabled ? "default" : "outline"}
                    disabled={busyId === r.id || Boolean(r.packageManaged)}
                    data-testid={`toggle-rule-${r.name}`}
                    onClick={() => void handleToggleEnabled(r)}
                  >
                    {r.enabled ? t("builder.rules.enabledBadge") : t("builder.rules.disabledBadge")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={Boolean(r.packageManaged)}
                    aria-label={t("builder.rules.editAria", { name: r.label })}
                    data-testid={`edit-rule-${r.name}`}
                    onClick={() => {
                      setEditingRule(r);
                      setEditorOpen(true);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={Boolean(r.packageManaged)}
                    aria-label={t("builder.rules.deleteAria", { name: r.label })}
                    data-testid={`delete-rule-${r.name}`}
                    onClick={() => setDeletingRule(r)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <RuleEditorDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        modelId={modelId}
        fields={fields}
        rule={editingRule}
        onSaved={invalidateRulesAndCatalog}
      />

      <Dialog
        open={deletingRule !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingRule(null);
        }}
      >
        <DialogContent data-testid="delete-rule-dialog">
          <DialogHeader>
            <DialogTitle>{t("builder.rules.deleteTitle")}</DialogTitle>
            <DialogDescription>
              {t("builder.rules.deleteConfirm", { name: deletingRule?.label ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setDeletingRule(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="confirm-delete-rule-btn"
              disabled={busyId !== null}
              onClick={() => void handleConfirmDelete()}
            >
              {t("common.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
