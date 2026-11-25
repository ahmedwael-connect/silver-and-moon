import { type CatalogModel, UI_SYSTEM_COLUMN_NAMES, type UiSystemColumnName } from "@erp/shared";
import { Columns3, RotateCcw } from "lucide-react";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { getOrderedUserFields } from "./column-preferences";

export interface ColumnChooserProps {
  model: CatalogModel;
  visibleColumnIds: readonly string[];
  onToggleColumn: (columnId: string) => void;
  onResetColumns: () => void;
}

function getSystemColumnLabel(sys: UiSystemColumnName, t: (key: string) => string): string {
  switch (sys) {
    case "createdAt":
      return t("list.sysCreatedAt");
    case "updatedAt":
      return t("list.sysUpdatedAt");
    case "createdBy":
      return t("list.sysCreatedBy");
    case "updatedBy":
      return t("list.sysUpdatedBy");
  }
}

export function ColumnChooser({
  model,
  visibleColumnIds,
  onToggleColumn,
  onResetColumns,
}: ColumnChooserProps): ReactElement {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  const orderedUserFields = getOrderedUserFields(model);
  const visibleSet = new Set(visibleColumnIds);
  const onlyOneVisible = visibleColumnIds.length <= 1;

  return (
    <div className="relative">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-expanded={open}
        aria-label={t("list.columnsMenuLabel")}
        data-testid="column-chooser-trigger"
        onClick={() => setOpen((prev) => !prev)}
        className="gap-1.5"
      >
        <Columns3 className="h-4 w-4" aria-hidden="true" />
        <span>{t("list.columnsButton")}</span>
      </Button>

      {open && (
        <div
          role="dialog"
          aria-label={t("list.columnsMenuLabel")}
          data-testid="column-chooser-panel"
          className="absolute end-0 top-10 z-30 w-64 rounded-md border border-border bg-card p-3 shadow-md"
        >
          <div className="space-y-3">
            <div>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t("list.userColumnsHeading")}
              </h3>
              <ul className="space-y-1">
                {orderedUserFields.map((f) => {
                  const checked = visibleSet.has(f.apiName);
                  const disabled = checked && onlyOneVisible;
                  return (
                    <li key={f.apiName}>
                      <label className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-accent">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          data-testid={`col-toggle-${f.apiName}`}
                          onChange={() => onToggleColumn(f.apiName)}
                          className="h-3.5 w-3.5 rounded border-input"
                        />
                        <span className="truncate">{f.label}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="border-t border-border pt-2">
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t("list.systemColumnsHeading")}
              </h3>
              <ul className="space-y-1">
                {UI_SYSTEM_COLUMN_NAMES.map((sys) => {
                  const checked = visibleSet.has(sys);
                  const disabled = checked && onlyOneVisible;
                  return (
                    <li key={sys}>
                      <label className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-accent">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          data-testid={`col-toggle-${sys}`}
                          onChange={() => onToggleColumn(sys)}
                          className="h-3.5 w-3.5 rounded border-input"
                        />
                        <span className="truncate">{getSystemColumnLabel(sys, t)}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="flex items-center justify-between border-t border-border pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid="reset-columns-btn"
                onClick={onResetColumns}
                className="h-7 gap-1 px-2 text-xs"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>{t("list.useModelDefaults")}</span>
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setOpen(false)}
                className="h-7 px-2 text-xs"
              >
                {t("common.close")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
