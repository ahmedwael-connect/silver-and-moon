import { Eye, Layers, Plus } from "lucide-react";
import { type ReactElement, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { DraftField } from "./draft";
import {
  FIELD_PRESETS,
  type FieldPresetId,
  instantiateFieldPreset,
  resolveUniqueApiName,
} from "./field-presets";

export interface FieldPresetsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingApiNames: readonly string[];
  onInsertFields: (fields: DraftField[], presetId: FieldPresetId) => void;
}

export function FieldPresetsDialog({
  open,
  onOpenChange,
  existingApiNames,
  onInsertFields,
}: FieldPresetsDialogProps): ReactElement {
  const { t } = useTranslation();
  const [previewPresetId, setPreviewPresetId] = useState<FieldPresetId>("address_block");

  const resolvedPreviewByPreset = useMemo(() => {
    const map = new Map<
      FieldPresetId,
      Array<{ apiName: string; baseApiName: string; label: string; type: string; widget?: string }>
    >();
    for (const preset of FIELD_PRESETS) {
      const taken = new Set(existingApiNames.map((n) => n.trim().toLowerCase()).filter(Boolean));
      const rows = preset.fields.map((spec) => {
        const resolved = resolveUniqueApiName(spec.apiName, taken);
        taken.add(resolved.toLowerCase());
        return {
          apiName: resolved,
          baseApiName: spec.apiName,
          label: spec.label,
          type: spec.type,
          ...(spec.widget ? { widget: spec.widget } : {}),
        };
      });
      map.set(preset.id, rows);
    }
    return map;
  }, [existingApiNames]);

  const activePreviewRows = resolvedPreviewByPreset.get(previewPresetId) ?? [];
  const activePreset = FIELD_PRESETS.find((p) => p.id === previewPresetId) ?? FIELD_PRESETS[0];

  const handleInsert = (presetId: FieldPresetId): void => {
    const fields = instantiateFieldPreset(presetId, existingApiNames);
    if (fields.length > 0) {
      onInsertFields(fields, presetId);
      onOpenChange(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90vh] max-w-3xl overflow-y-auto"
        data-testid="field-presets-dialog"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Layers className="h-5 w-5 text-primary" aria-hidden="true" />
            <span>{t("builder.presets.dialogTitle")}</span>
          </DialogTitle>
          <DialogDescription>{t("builder.presets.dialogDescription")}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-2">
          {FIELD_PRESETS.map((preset) => {
            const isSelected = previewPresetId === preset.id;
            const resolvedRows = resolvedPreviewByPreset.get(preset.id) ?? [];
            return (
              <div
                key={preset.id}
                data-testid={`preset-card-${preset.id}`}
                className={`flex flex-col justify-between gap-3 rounded-lg border p-3.5 transition-colors ${
                  isSelected
                    ? "border-primary bg-primary/5"
                    : "border-border bg-card hover:bg-accent/30"
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold leading-tight">{t(preset.titleKey)}</h3>
                    <Badge variant="outline" className="shrink-0 text-[11px]">
                      {t("builder.presets.fieldCount", { count: preset.fields.length })}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">{t(preset.descriptionKey)}</p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {resolvedRows.map((row) => (
                      <Badge
                        key={row.apiName}
                        variant="secondary"
                        className="font-mono text-[11px] font-normal"
                      >
                        {row.apiName}
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-border/60 pt-2.5">
                  <Button
                    type="button"
                    variant={isSelected ? "secondary" : "ghost"}
                    size="sm"
                    data-testid={`preview-preset-${preset.id}`}
                    onClick={() => setPreviewPresetId(preset.id)}
                  >
                    <Eye className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("builder.presets.previewAction")}</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    data-testid={`insert-preset-${preset.id}`}
                    onClick={() => handleInsert(preset.id)}
                  >
                    <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("builder.presets.insertAction")}</span>
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        {activePreset && (
          <div
            data-testid="preset-preview-panel"
            className="space-y-2 rounded-lg border border-dashed border-border bg-muted/20 p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("builder.presets.previewHeading", { name: t(activePreset.titleKey) })}
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="insert-previewed-preset-btn"
                onClick={() => handleInsert(activePreset.id)}
              >
                <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {t("builder.presets.insertCountAction", { count: activePreviewRows.length })}
                </span>
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-start text-xs">
                <thead>
                  <tr className="border-b border-border/70 text-muted-foreground">
                    <th className="py-1.5 pe-3 font-medium">
                      {t("builder.modelDetail.columns.label")}
                    </th>
                    <th className="py-1.5 pe-3 font-medium">
                      {t("builder.modelDetail.columns.apiName")}
                    </th>
                    <th className="py-1.5 pe-3 font-medium">
                      {t("builder.modelDetail.columns.type")}
                    </th>
                    <th className="py-1.5 font-medium">{t("builder.presets.widgetColumn")}</th>
                  </tr>
                </thead>
                <tbody>
                  {activePreviewRows.map((row) => (
                    <tr key={row.apiName} className="border-b border-border/40 last:border-b-0">
                      <td className="py-1.5 pe-3 font-medium">{row.label}</td>
                      <td className="py-1.5 pe-3 font-mono">
                        <span>{row.apiName}</span>
                        {row.apiName !== row.baseApiName && (
                          <Badge
                            variant="outline"
                            className="ms-1.5 border-amber-600/40 bg-amber-500/10 text-[10px] text-amber-900 dark:text-amber-200"
                          >
                            {t("builder.presets.dedupedBadge")}
                          </Badge>
                        )}
                      </td>
                      <td className="py-1.5 pe-3">
                        <Badge variant="outline" className="text-[10px]">
                          {t(`builder.fieldEditor.types.${row.type}`)}
                        </Badge>
                      </td>
                      <td className="py-1.5 text-muted-foreground">
                        {row.widget ?? t("form.booleanEmpty")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
