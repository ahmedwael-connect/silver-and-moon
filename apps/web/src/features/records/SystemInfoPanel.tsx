import type { DataRecord, ModelScope } from "@erp/shared";
import { Check, ChevronDown, ChevronRight, Copy } from "lucide-react";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "./format";

export interface SystemInfoPanelProps {
  record: DataRecord;
  scope: ModelScope;
  companyCode: string;
}

export function SystemInfoPanel({
  record,
  scope,
  companyCode,
}: SystemInfoPanelProps): ReactElement {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  const created = record.createdAt
    ? formatDateTime(record.createdAt, undefined, i18n.language)
    : null;
  const updated = record.updatedAt
    ? formatDateTime(record.updatedAt, undefined, i18n.language)
    : null;

  function handleCopyId(): void {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(record.id);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <section
      aria-label={t("form.systemPanel.title")}
      data-testid="system-info-panel"
      className="rounded-md border border-border bg-card"
    >
      <button
        type="button"
        aria-expanded={expanded}
        data-testid="system-panel-toggle"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between px-4 py-3 text-start text-sm font-medium text-foreground hover:bg-muted/40 focus:outline-none focus:ring-2 focus:ring-ring"
      >
        <span>{t("form.systemPanel.title")}</span>
        {expanded ? (
          <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        ) : (
          <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        )}
      </button>

      {expanded && (
        <dl
          data-testid="system-panel-body"
          className="grid grid-cols-1 gap-3 border-t border-border px-4 py-3 text-xs sm:grid-cols-2 lg:grid-cols-3"
        >
          <div className="space-y-1">
            <dt className="font-medium text-muted-foreground">{t("form.systemPanel.id")}</dt>
            <dd className="flex items-center gap-2 font-mono text-foreground">
              <span className="truncate" data-testid="system-record-id">
                {record.id}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={t("form.actions.copy")}
                data-testid="copy-record-id-btn"
                onClick={handleCopyId}
                className="h-6 px-2 text-xs"
              >
                {copied ? (
                  <>
                    <Check className="me-1 h-3 w-3" aria-hidden="true" />
                    <span>{t("form.actions.copied")}</span>
                  </>
                ) : (
                  <>
                    <Copy className="me-1 h-3 w-3" aria-hidden="true" />
                    <span>{t("form.actions.copy")}</span>
                  </>
                )}
              </Button>
            </dd>
          </div>

          <div className="space-y-1">
            <dt className="font-medium text-muted-foreground">{t("form.systemPanel.createdAt")}</dt>
            <dd title={created?.utcTooltip} data-testid="system-created-at">
              {created?.localText ?? t("list.emptyCell")}
            </dd>
          </div>

          <div className="space-y-1">
            <dt className="font-medium text-muted-foreground">{t("form.systemPanel.createdBy")}</dt>
            <dd className="font-mono" data-testid="system-created-by">
              {record.createdBy ?? t("list.emptyCell")}
            </dd>
          </div>

          <div className="space-y-1">
            <dt className="font-medium text-muted-foreground">{t("form.systemPanel.updatedAt")}</dt>
            <dd title={updated?.utcTooltip} data-testid="system-updated-at">
              {updated?.localText ?? t("list.emptyCell")}
            </dd>
          </div>

          <div className="space-y-1">
            <dt className="font-medium text-muted-foreground">{t("form.systemPanel.updatedBy")}</dt>
            <dd className="font-mono" data-testid="system-updated-by">
              {record.updatedBy ?? t("list.emptyCell")}
            </dd>
          </div>

          {scope === "company" && (
            <div className="space-y-1">
              <dt className="font-medium text-muted-foreground">{t("form.systemPanel.company")}</dt>
              <dd className="font-medium" data-testid="system-company-code">
                {companyCode}
              </dd>
            </div>
          )}
        </dl>
      )}
    </section>
  );
}
