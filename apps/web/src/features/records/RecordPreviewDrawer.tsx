import {
  type CatalogField,
  type CatalogModel,
  type DataRecord,
  extractSelectOptions,
} from "@erp/shared";
import { ExternalLink, Loader2, Save, X } from "lucide-react";
import { type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { updateRecord } from "@/lib/api/data";
import { getRecordDisplayLabel } from "./display-field";
import { isInlineCellEditable } from "./InlineEditableTable";

export interface RecordPreviewDrawerProps {
  open: boolean;
  record: DataRecord | null;
  model: CatalogModel;
  appApiName: string;
  companyId: string | null;
  userRoles?: readonly string[];
  onClose: () => void;
  onOpenFullSheet: (record: DataRecord) => void;
  onSaved?: (updated: DataRecord) => void;
}

const EDITABLE_TYPES = new Set(["text", "number", "decimal", "boolean", "date", "select"]);
const EMPTY_PLACEHOLDER = "—";

export function RecordPreviewDrawer({
  open,
  record,
  model,
  appApiName,
  companyId,
  userRoles = [],
  onClose,
  onOpenFullSheet,
  onSaved,
}: RecordPreviewDrawerProps): ReactElement | null {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (record) {
      setDraft({ ...record });
      setErrorMsg(null);
    }
  }, [record]);

  if (!open || !record) {
    return null;
  }

  const label = getRecordDisplayLabel(record, model);
  const keyFields: CatalogField[] = model.fields
    .filter((f) => f.type !== "one_to_many" && f.type !== "many_to_many")
    .slice(0, 8);
  const canEdit = model.permissions.update && !record.archivedAt;

  const handleSave = async (): Promise<void> => {
    if (!canEdit) return;
    setSaving(true);
    setErrorMsg(null);
    const patch: Record<string, unknown> = {};
    for (const f of keyFields) {
      if (!isInlineCellEditable(model, f, record, userRoles)) continue;
      if (draft[f.apiName] !== record[f.apiName]) {
        const raw = draft[f.apiName];
        if (
          raw === "" &&
          (f.type === "date" || f.type === "decimal" || f.type === "select" || f.type === "number")
        ) {
          patch[f.apiName] = null;
        } else {
          patch[f.apiName] = raw;
        }
      }
    }
    if (Object.keys(patch).length === 0) {
      setSaving(false);
      return;
    }
    try {
      const res = await updateRecord({
        companyId,
        app: appApiName,
        model: model.apiName,
        id: record.id,
        payload: patch,
        ifMatch: record.updatedAt ?? null,
      });
      onSaved?.(res.data);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : t("preview.saveError"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <aside
      aria-label={t("preview.drawerAria")}
      data-testid="record-preview-drawer"
      className="flex h-full w-full max-w-md shrink-0 flex-col border-s border-border bg-card shadow-lg"
    >
      <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            {model.label}
          </p>
          <h2
            className="truncate text-base font-semibold text-foreground"
            data-testid="preview-title"
          >
            {label}
          </h2>
        </div>
        <button
          type="button"
          aria-label={t("common.close")}
          data-testid="preview-close-btn"
          onClick={onClose}
          className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {errorMsg && (
          <div
            role="alert"
            data-testid="preview-error"
            className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {errorMsg}
          </div>
        )}

        {keyFields.map((field) => {
          const val = draft[field.apiName];
          const isEditable =
            canEdit &&
            EDITABLE_TYPES.has(field.type) &&
            isInlineCellEditable(model, field, record, userRoles);

          return (
            <div key={field.apiName} className="space-y-1">
              <Label
                htmlFor={`preview-field-${field.apiName}`}
                className="text-xs text-muted-foreground"
              >
                {field.label}
              </Label>
              {isEditable && field.type === "boolean" ? (
                <div>
                  <input
                    id={`preview-field-${field.apiName}`}
                    data-testid={`preview-input-${field.apiName}`}
                    type="checkbox"
                    checked={Boolean(val)}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, [field.apiName]: e.target.checked }))
                    }
                    className="h-4 w-4 rounded border-input"
                  />
                </div>
              ) : isEditable && field.type === "select" ? (
                <select
                  id={`preview-field-${field.apiName}`}
                  data-testid={`preview-input-${field.apiName}`}
                  value={val === null || val === undefined ? "" : String(val)}
                  onChange={(e) => {
                    const nextVal = e.target.value === "" ? null : e.target.value;
                    setDraft((prev) => ({ ...prev, [field.apiName]: nextVal }));
                  }}
                  className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="">{EMPTY_PLACEHOLDER}</option>
                  {extractSelectOptions(field.config).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              ) : isEditable ? (
                <input
                  id={`preview-field-${field.apiName}`}
                  data-testid={`preview-input-${field.apiName}`}
                  type={
                    field.type === "number" ? "number" : field.type === "date" ? "date" : "text"
                  }
                  value={val === null || val === undefined ? "" : String(val)}
                  onChange={(e) => {
                    const nextVal =
                      field.type === "number"
                        ? e.target.value === ""
                          ? null
                          : Number(e.target.value)
                        : (field.type === "date" || field.type === "decimal") &&
                            e.target.value === ""
                          ? null
                          : e.target.value;
                    setDraft((prev) => ({ ...prev, [field.apiName]: nextVal }));
                  }}
                  className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              ) : (
                <p className="rounded-md bg-muted/40 px-2.5 py-1.5 text-sm text-foreground">
                  {val === null || val === undefined || val === ""
                    ? "—"
                    : typeof val === "object" && !Array.isArray(val)
                      ? getRecordDisplayLabel(val as Record<string, unknown>)
                      : String(val)}
                </p>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="preview-open-full-btn"
          onClick={() => onOpenFullSheet(record)}
          className="gap-1.5 text-xs"
        >
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t("preview.openFullSheet")}</span>
        </Button>
        {canEdit && (
          <Button
            type="button"
            size="sm"
            data-testid="preview-save-btn"
            disabled={saving}
            onClick={() => void handleSave()}
            className="gap-1.5 text-xs"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{t("common.save")}</span>
          </Button>
        )}
      </div>
    </aside>
  );
}
