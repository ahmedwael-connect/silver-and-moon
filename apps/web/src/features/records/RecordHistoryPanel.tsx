import type { CatalogField, RecordHistoryAction, RecordHistoryEntry } from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ChevronDown, ChevronRight, History } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { fetchRecordHistory } from "@/lib/api/data";
import { getErrorMessage } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";
import { formatDateTime } from "./format";
import { formatHistoryEntries } from "./history-helpers";

export interface RecordHistoryPanelProps {
  companyCode: string;
  companyId: string | null;
  appApiName: string;
  modelApiName: string;
  recordId: string;
  recordUpdatedAt?: string;
  recordArchivedAt?: string | null;
  fields: readonly CatalogField[];
}

const PAGE_SIZE = 20;

function actionBadgeVariant(action: RecordHistoryAction): "default" | "secondary" | "outline" {
  switch (action) {
    case "create":
      return "default";
    case "delete":
    case "archive":
    case "restore":
      return "secondary";
    case "update":
      return "outline";
  }
}

export function RecordHistoryPanel({
  companyCode,
  companyId,
  appApiName,
  modelApiName,
  recordId,
  recordUpdatedAt,
  recordArchivedAt,
  fields,
}: RecordHistoryPanelProps): ReactElement {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [offset, setOffset] = useState(0);
  const [accumulated, setAccumulated] = useState<RecordHistoryEntry[]>([]);

  useEffect(() => {
    setOffset(0);
    setAccumulated([]);
  }, [recordId, recordUpdatedAt, recordArchivedAt]);

  const historyQuery = useQuery({
    queryKey: queryKeys.data.history(companyCode, appApiName, modelApiName, recordId, {
      offset,
      limit: PAGE_SIZE,
      recordUpdatedAt,
      recordArchivedAt,
    }),
    queryFn: ({ signal }) =>
      fetchRecordHistory(
        {
          companyId,
          app: appApiName,
          model: modelApiName,
          id: recordId,
          limit: PAGE_SIZE,
          offset,
        },
        signal,
      ),
    enabled: open,
  });

  useEffect(() => {
    if (!historyQuery.data) {
      return;
    }
    if (offset === 0) {
      setAccumulated(historyQuery.data.data);
    } else {
      setAccumulated((prev) => {
        const seen = new Set(prev.map((e) => e.id));
        const next = [...prev];
        for (const item of historyQuery.data.data) {
          if (!seen.has(item.id)) {
            next.push(item);
          }
        }
        return next;
      });
    }
  }, [historyQuery.data, offset]);

  const formattedEntries = useMemo(
    () =>
      formatHistoryEntries(accumulated, fields, t("records.history.emptyValue"), {
        trueLabel: t("common.yes"),
        falseLabel: t("common.no"),
      }),
    [accumulated, fields, t],
  );

  const hasMore = historyQuery.data?.page.hasMore ?? false;

  return (
    <section
      data-testid="record-history-panel"
      aria-label={t("records.history.title")}
      className="rounded-md border border-border bg-card"
    >
      <button
        type="button"
        aria-expanded={open}
        data-testid="record-history-toggle"
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-start text-sm font-medium text-foreground hover:bg-muted/40 focus:outline-none focus:ring-2 focus:ring-ring"
      >
        <span className="flex items-center gap-2">
          <History className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <span>{t("records.history.title")}</span>
        </span>
        {open ? (
          <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        ) : (
          <ChevronRight
            className="h-4 w-4 text-muted-foreground rtl:rotate-180"
            aria-hidden="true"
          />
        )}
      </button>

      {open && (
        <div className="space-y-3 border-t border-border px-4 py-3">
          {historyQuery.isLoading && accumulated.length === 0 ? (
            <p className="text-xs text-muted-foreground" data-testid="record-history-loading">
              {t("records.history.loading")}
            </p>
          ) : historyQuery.isError ? (
            <p role="alert" className="text-xs text-destructive" data-testid="record-history-error">
              {getErrorMessage(t, historyQuery.error)}
            </p>
          ) : formattedEntries.length === 0 ? (
            <p className="text-xs text-muted-foreground" data-testid="record-history-empty">
              {t("records.history.empty")}
            </p>
          ) : (
            <ul className="space-y-3" data-testid="record-history-list">
              {formattedEntries.map((entry) => (
                <li
                  key={entry.id}
                  data-testid={`history-entry-${entry.action}`}
                  className="space-y-1.5 rounded-md border border-border/70 bg-background p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={actionBadgeVariant(entry.action)}>
                        {t(`records.history.actions.${entry.action}`)}
                      </Badge>
                      <span className="text-muted-foreground">
                        {entry.actorId
                          ? t("records.history.byActor", { actor: entry.actorId })
                          : t("records.history.bySystem")}
                      </span>
                    </div>
                    <time dateTime={entry.createdAt} className="text-muted-foreground">
                      {formatDateTime(entry.createdAt).localText}
                    </time>
                  </div>

                  {entry.diffs.length > 0 && (
                    <dl className="space-y-1 border-t border-border/50 pt-2">
                      {entry.diffs.map((diff) => (
                        <div
                          key={diff.fieldName}
                          data-testid={`history-diff-${diff.fieldName}`}
                          className="flex flex-wrap items-baseline gap-1.5"
                        >
                          <dt className="font-medium text-foreground">{diff.fieldLabel}</dt>
                          <dd className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                            <span className="line-through">{diff.oldText}</span>
                            <ArrowRight
                              className="h-3 w-3 shrink-0 rtl:rotate-180"
                              aria-hidden="true"
                            />
                            <span className="font-medium text-foreground">{diff.newText}</span>
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </li>
              ))}
            </ul>
          )}

          {hasMore && (
            <div className="flex justify-center pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={historyQuery.isFetching}
                data-testid="record-history-load-more"
                onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
              >
                {t("records.history.loadMore")}
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
