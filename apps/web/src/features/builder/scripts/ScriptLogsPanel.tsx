import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { listScriptLogs } from "@/lib/api/scripts";
import { queryKeys } from "@/lib/query-keys";

export interface ScriptLogsPanelProps {
  scriptId: string;
}

function formatRevision(rev: number): string {
  return `v${rev}`;
}

function formatDuration(ms: number): string {
  return `${ms}ms`;
}

function formatLogLevel(level: string): string {
  return `[${level}]`;
}

export function ScriptLogsPanel({ scriptId }: ScriptLogsPanelProps): ReactElement {
  const { t } = useTranslation();

  const logsQuery = useQuery({
    queryKey: queryKeys.meta.scriptLogs(scriptId, { limit: 25, offset: 0 }),
    queryFn: ({ signal }) => listScriptLogs(scriptId, { limit: 25, offset: 0 }, signal),
  });

  if (logsQuery.isPending) {
    return <PageLoading />;
  }
  if (logsQuery.isError) {
    return <ErrorState error={logsQuery.error} onRetry={() => void logsQuery.refetch()} />;
  }

  const rows = logsQuery.data.data;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{t("builder.scripts.logs.subheading")}</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void logsQuery.refetch()}
          disabled={logsQuery.isFetching}
        >
          <RefreshCw className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
          {t("common.refresh")}
        </Button>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("builder.scripts.logs.empty")}</p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-start font-medium">
                  {t("builder.scripts.logs.colTime")}
                </th>
                <th className="px-3 py-2 text-start font-medium">
                  {t("builder.scripts.logs.colRevision")}
                </th>
                <th className="px-3 py-2 text-start font-medium">
                  {t("builder.scripts.logs.colStatus")}
                </th>
                <th className="px-3 py-2 text-start font-medium">
                  {t("builder.scripts.logs.colDuration")}
                </th>
                <th className="px-3 py-2 text-start font-medium">
                  {t("builder.scripts.logs.colOutput")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((entry) => (
                <tr key={entry.id} className="align-top">
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-muted-foreground">
                    {new Date(entry.createdAt).toLocaleString()}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">
                    {formatRevision(entry.revision)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <Badge
                      variant={entry.status === "ok" ? "default" : "outline"}
                      className={
                        entry.status === "ok"
                          ? undefined
                          : "border-destructive/40 bg-destructive/10 text-destructive"
                      }
                    >
                      {entry.status}
                    </Badge>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">
                    {formatDuration(entry.durationMs)}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {entry.errorMessage && (
                      <div className="mb-1 text-destructive">
                        {entry.errorCode ? `${formatLogLevel(entry.errorCode)} ` : ""}
                        {entry.errorMessage}
                      </div>
                    )}
                    {entry.logs.length > 0 ? (
                      <ul dir="ltr" className="space-y-0.5 font-mono text-xs">
                        {entry.logs.map((l, idx) => (
                          <li key={idx}>
                            <span className="font-semibold uppercase">
                              {formatLogLevel(l.level)}
                            </span>{" "}
                            {l.message}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      !entry.errorMessage && (
                        <span className="text-muted-foreground">
                          {t("common.emptyDash", { defaultValue: "—" })}
                        </span>
                      )
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
