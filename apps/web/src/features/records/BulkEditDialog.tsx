import type { CatalogField, CatalogModel } from "@erp/shared";
import { type FormEvent, type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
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
import { getBulkEditableFields } from "./bulk-views-helpers";

export interface BulkEditDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  model: CatalogModel;
  selectedCount: number;
  isBusy: boolean;
  onSubmit: (patch: Record<string, unknown>) => void;
}

function getSelectOptions(field: CatalogField): Array<{ value: string; label: string }> {
  const raw = field.config?.options;
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: Array<{ value: string; label: string }> = [];
  for (const item of raw) {
    if (typeof item === "string") {
      result.push({ value: item, label: item });
    } else if (
      typeof item === "object" &&
      item !== null &&
      "value" in item &&
      typeof (item as { value: unknown }).value === "string"
    ) {
      const val = (item as { value: string }).value;
      const lbl =
        "label" in item && typeof (item as { label: unknown }).label === "string"
          ? (item as { label: string }).label
          : val;
      result.push({ value: val, label: lbl });
    }
  }
  return result;
}

function parseFieldValue(field: CatalogField, rawText: string, clearValue: boolean): unknown {
  if (clearValue && !field.required) {
    return null;
  }
  switch (field.type) {
    case "number": {
      const n = Number(rawText);
      return Number.isFinite(n) ? n : rawText;
    }
    case "boolean":
      return rawText === "true";
    default:
      return rawText;
  }
}

export function BulkEditDialog({
  open,
  onOpenChange,
  model,
  selectedCount,
  isBusy,
  onSubmit,
}: BulkEditDialogProps): ReactElement {
  const { t } = useTranslation();
  const editableFields = useMemo(() => getBulkEditableFields(model), [model]);
  const [selectedFieldName, setSelectedFieldName] = useState<string>(
    editableFields[0]?.apiName ?? "",
  );
  const [rawValue, setRawValue] = useState<string>("");
  const [clearValue, setClearValue] = useState<boolean>(false);

  useEffect(() => {
    if (open) {
      const first = editableFields[0]?.apiName ?? "";
      setSelectedFieldName(first);
      setRawValue(editableFields[0]?.type === "boolean" ? "false" : "");
      setClearValue(false);
    }
  }, [open, editableFields]);

  const activeField = editableFields.find((f) => f.apiName === selectedFieldName);

  const handleFieldChange = (apiName: string): void => {
    setSelectedFieldName(apiName);
    const next = editableFields.find((f) => f.apiName === apiName);
    setRawValue(next?.type === "boolean" ? "false" : "");
    setClearValue(false);
  };

  const handleSubmit = (e: FormEvent): void => {
    e.preventDefault();
    if (!activeField) {
      return;
    }
    const parsed = parseFieldValue(activeField, rawValue, clearValue);
    onSubmit({ [activeField.apiName]: parsed });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="bulk-edit-dialog">
        <DialogHeader>
          <DialogTitle>{t("bulk.editDialogTitle", { count: selectedCount })}</DialogTitle>
          <DialogDescription>{t("bulk.editDialogDescription")}</DialogDescription>
        </DialogHeader>

        {editableFields.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("bulk.noEditableFields")}</p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="bulk-edit-field">{t("bulk.fieldLabel")}</Label>
              <select
                id="bulk-edit-field"
                data-testid="bulk-edit-field-select"
                value={selectedFieldName}
                onChange={(e) => handleFieldChange(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {editableFields.map((field) => (
                  <option key={field.apiName} value={field.apiName}>
                    {field.label}
                  </option>
                ))}
              </select>
            </div>

            {activeField && !clearValue && (
              <div className="space-y-1.5">
                <Label htmlFor="bulk-edit-value">{t("bulk.valueLabel")}</Label>
                {activeField.type === "select" ? (
                  <select
                    id="bulk-edit-value"
                    data-testid="bulk-edit-value-input"
                    value={rawValue}
                    onChange={(e) => setRawValue(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    {getSelectOptions(activeField).map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                ) : activeField.type === "boolean" ? (
                  <select
                    id="bulk-edit-value"
                    data-testid="bulk-edit-value-input"
                    value={rawValue}
                    onChange={(e) => setRawValue(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    <option value="true">{t("common.yes")}</option>
                    <option value="false">{t("common.no")}</option>
                  </select>
                ) : (
                  <Input
                    id="bulk-edit-value"
                    data-testid="bulk-edit-value-input"
                    type={
                      activeField.type === "number"
                        ? "number"
                        : activeField.type === "date"
                          ? "date"
                          : "text"
                    }
                    value={rawValue}
                    onChange={(e) => setRawValue(e.target.value)}
                    required={activeField.required}
                  />
                )}
              </div>
            )}

            {activeField && !activeField.required && (
              <div className="flex items-center gap-2">
                <input
                  id="bulk-edit-clear"
                  type="checkbox"
                  checked={clearValue}
                  onChange={(e) => setClearValue(e.target.checked)}
                  className="h-4 w-4 rounded border-input"
                />
                <Label htmlFor="bulk-edit-clear" className="text-xs font-normal">
                  {t("bulk.clearValue")}
                </Label>
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={isBusy}
              >
                {t("bulk.cancel")}
              </Button>
              <Button type="submit" disabled={isBusy} data-testid="bulk-edit-submit-btn">
                {isBusy ? t("bulk.applying") : t("bulk.applyEdit", { count: selectedCount })}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
