import type { FieldDto, ModelIndexDto } from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Plus, Trash2 } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createModelIndex, deleteModelIndex, listModelIndexes } from "@/lib/api/analytics";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

export interface ModelIndexesCardProps {
  modelId: string;
  fields: ReadonlyArray<FieldDto>;
}

export function ModelIndexesCard({ modelId, fields }: ModelIndexesCardProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [indexName, setIndexName] = useState("");
  const [selectedFieldIds, setSelectedFieldIds] = useState<string[]>([]);
  const [isUnique, setIsUnique] = useState(false);
  const [deletingIndex, setDeletingIndex] = useState<ModelIndexDto | null>(null);

  const indexesQuery = useQuery({
    queryKey: queryKeys.meta.indexes(modelId),
    queryFn: () => listModelIndexes(modelId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createModelIndex(modelId, {
        name: indexName.trim(),
        fieldIds: selectedFieldIds,
        isUnique,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.meta.indexes(modelId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.meta.changes(modelId) });
      toast.success(t("builder.indexes.created"));
      setCreateOpen(false);
      setIndexName("");
      setSelectedFieldIds([]);
      setIsUnique(false);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        toast.error(t(`errors.${err.code}`, { defaultValue: err.message }));
      } else {
        toast.error(t("errors.INTERNAL_ERROR"));
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (indexId: string) => deleteModelIndex(modelId, indexId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.meta.indexes(modelId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.meta.changes(modelId) });
      toast.success(t("builder.indexes.deleted"));
      setDeletingIndex(null);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        toast.error(t(`errors.${err.code}`, { defaultValue: err.message }));
      } else {
        toast.error(t("errors.INTERNAL_ERROR"));
      }
    },
  });

  const toggleField = (fieldId: string): void => {
    setSelectedFieldIds((prev) => {
      if (prev.includes(fieldId)) {
        return prev.filter((id) => id !== fieldId);
      }
      if (prev.length >= 6) {
        return prev;
      }
      return [...prev, fieldId];
    });
  };

  const indexes = indexesQuery.data?.indexes ?? [];

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <CardTitle className="text-base">{t("builder.indexes.heading")}</CardTitle>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setCreateOpen(true)}
          disabled={fields.length === 0}
        >
          <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
          {t("builder.indexes.addButton")}
        </Button>
      </CardHeader>
      <CardContent>
        {indexesQuery.isLoading ? (
          <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
        ) : indexes.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("builder.indexes.empty")}</p>
        ) : (
          <ul className="divide-y divide-border">
            {indexes.map((idx) => (
              <li key={idx.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-medium">{idx.name}</span>
                    {idx.isUnique && (
                      <Badge variant="secondary">{t("builder.indexes.uniqueBadge")}</Badge>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {t("builder.indexes.fieldsSummary", {
                      fields: idx.fieldApiNames.join(", "),
                    })}
                  </p>
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={t("builder.indexes.deleteAria", { name: idx.name })}
                  onClick={() => setDeletingIndex(idx)}
                >
                  <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("builder.indexes.createTitle")}</DialogTitle>
            <DialogDescription>{t("builder.indexes.createDescription")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="index-name-input">{t("builder.indexes.nameLabel")}</Label>
              <Input
                id="index-name-input"
                value={indexName}
                onChange={(e) => setIndexName(e.target.value)}
                placeholder={t("builder.indexes.namePlaceholder")}
              />
            </div>

            <div className="space-y-2">
              <Label>{t("builder.indexes.fieldsLabel")}</Label>
              <div className="max-h-48 space-y-2 overflow-y-auto rounded-md border border-border p-3">
                {fields.map((field) => {
                  const checked = selectedFieldIds.includes(field.id);
                  return (
                    <label
                      key={field.id}
                      className="flex cursor-pointer items-center gap-2 text-sm"
                    >
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded border-input"
                        checked={checked}
                        onChange={() => toggleField(field.id)}
                      />
                      <span>{field.label}</span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {field.apiName}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input"
                checked={isUnique}
                onChange={(e) => setIsUnique(e.target.checked)}
              />
              <span>{t("builder.indexes.uniqueLabel")}</span>
            </label>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              disabled={
                createMutation.isPending ||
                indexName.trim().length === 0 ||
                selectedFieldIds.length === 0
              }
              onClick={() => createMutation.mutate()}
            >
              {t("builder.indexes.saveButton")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deletingIndex !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingIndex(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("builder.indexes.deleteTitle")}</DialogTitle>
            <DialogDescription>
              {t("builder.indexes.deleteDescription", {
                name: deletingIndex?.name ?? "",
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeletingIndex(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (deletingIndex) {
                  deleteMutation.mutate(deletingIndex.id);
                }
              }}
            >
              {t("common.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
