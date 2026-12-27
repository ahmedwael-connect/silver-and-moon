import type { DataRecord, DryRunScriptResult, ModelWithFieldsDto } from "@erp/shared";
import { Database, History, Play, Sparkles } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { fetchRecordList } from "@/lib/api/data";
import { dryRunScript } from "@/lib/api/scripts";
import { ApiError } from "@/lib/errors";
import {
  buildSampleRecordFromModel,
  computeRecordDiff,
  type RecordDiffKind,
} from "./lunarscript-recipes";
import { parseSampleJsonObject } from "./script-editor-helpers";

export interface ScriptTestPanelProps {
  scriptId: string;
  sourceTs: string;
  modelDetail?: ModelWithFieldsDto | undefined;
  appApiName?: string | undefined;
  modelApiName?: string | undefined;
  companyId?: string | null | undefined;
}

type LogLevelFilter = "all" | "info" | "warn" | "error";

interface RunHistoryEntry {
  id: string;
  timestamp: string;
  recordSnapshot: Record<string, unknown>;
  result: DryRunScriptResult;
}

const MAX_RUN_HISTORY = 10;
const LOG_LEVELS: readonly LogLevelFilter[] = ["all", "info", "warn", "error"] as const;

function formatLogTag(level: string): string {
  return `[${level}]`;
}

function formatDiffValue(value: unknown): string {
  if (value === undefined) return "—";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function formatRecordOptionLabel(record: DataRecord): string {
  const display =
    typeof record.name === "string" && record.name.trim()
      ? record.name
      : typeof record.reference === "string" && record.reference.trim()
        ? record.reference
        : typeof record.title === "string" && record.title.trim()
          ? record.title
          : typeof record.label === "string" && record.label.trim()
            ? record.label
            : null;
  const shortId = record.id.slice(0, 8);
  return display ? `${display} (${shortId})` : record.id;
}

function diffBadgeClass(kind: RecordDiffKind): string {
  if (kind === "added") {
    return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  }
  if (kind === "removed") {
    return "border-destructive/40 bg-destructive/10 text-destructive";
  }
  return "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300";
}

export function ScriptTestPanel({
  scriptId,
  sourceTs,
  modelDetail,
  appApiName,
  modelApiName,
  companyId,
}: ScriptTestPanelProps): ReactElement {
  const { t } = useTranslation();
  const [recordJson, setRecordJson] = useState("{}");
  const [previousJson, setPreviousJson] = useState("");
  const [running, setRunning] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [result, setResult] = useState<DryRunScriptResult | null>(null);
  const [lastRunInput, setLastRunInput] = useState<Record<string, unknown>>({});
  const [logFilter, setLogFilter] = useState<LogLevelFilter>("all");
  const [history, setHistory] = useState<RunHistoryEntry[]>([]);

  const [sampleRecords, setSampleRecords] = useState<DataRecord[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [selectedRecordId, setSelectedRecordId] = useState("");

  const canLoadRecords = Boolean(appApiName && modelApiName);

  useEffect(() => {
    if (!canLoadRecords || !appApiName || !modelApiName) {
      setSampleRecords([]);
      return undefined;
    }
    const controller = new AbortController();
    let active = true;
    setLoadingRecords(true);
    fetchRecordList(
      {
        companyId: companyId ?? null,
        app: appApiName,
        model: modelApiName,
        limit: 20,
        offset: 0,
        withTotal: false,
      },
      controller.signal,
    )
      .then((res) => {
        if (active) {
          setSampleRecords(res.data);
        }
      })
      .catch(() => {
        if (active) {
          setSampleRecords([]);
        }
      })
      .finally(() => {
        if (active) {
          setLoadingRecords(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [canLoadRecords, appApiName, modelApiName, companyId]);

  const handleAutoFill = (): void => {
    if (!modelDetail) return;
    const sample = buildSampleRecordFromModel(modelDetail);
    setRecordJson(JSON.stringify(sample, null, 2));
    setValidationError(null);
  };

  const handleLoadRecord = (recordId: string): void => {
    setSelectedRecordId(recordId);
    if (!recordId) return;
    const found = sampleRecords.find((r) => r.id === recordId);
    if (!found) return;
    setRecordJson(JSON.stringify(found, null, 2));
    setValidationError(null);
  };

  const handleRun = async (): Promise<void> => {
    setValidationError(null);
    setApiError(null);

    const parsedRecord = parseSampleJsonObject(recordJson);
    if (!parsedRecord.ok) {
      setValidationError(
        t(`builder.scripts.test.${parsedRecord.errorKey}`, {
          field: t("builder.scripts.test.recordLabel"),
        }),
      );
      return;
    }

    let previous: Record<string, unknown> | undefined;
    if (previousJson.trim() !== "") {
      const parsedPrev = parseSampleJsonObject(previousJson);
      if (!parsedPrev.ok) {
        setValidationError(
          t(`builder.scripts.test.${parsedPrev.errorKey}`, {
            field: t("builder.scripts.test.previousLabel"),
          }),
        );
        return;
      }
      previous = parsedPrev.value;
    }

    setRunning(true);
    try {
      const res = await dryRunScript(scriptId, {
        record: parsedRecord.value,
        ...(previous !== undefined ? { previous } : {}),
        sourceTs,
      });
      setResult(res);
      setLastRunInput(parsedRecord.value);
      setHistory((prev) => {
        const entry: RunHistoryEntry = {
          id: `${Date.now()}-${prev.length}`,
          timestamp: new Date().toLocaleTimeString(),
          recordSnapshot: parsedRecord.value,
          result: res,
        };
        return [entry, ...prev].slice(0, MAX_RUN_HISTORY);
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setApiError(`${err.code}: ${err.message}`);
      } else {
        setApiError(t("errors.UNKNOWN"));
      }
    } finally {
      setRunning(false);
    }
  };

  const diffEntries = useMemo(() => {
    if (!result) return [];
    const rawResult = result.result;
    if (typeof rawResult === "object" && rawResult !== null && !Array.isArray(rawResult)) {
      return computeRecordDiff(lastRunInput, {
        ...lastRunInput,
        ...(rawResult as Record<string, unknown>),
      });
    }
    return computeRecordDiff(lastRunInput, rawResult);
  }, [lastRunInput, result]);

  const filteredLogs = useMemo(() => {
    if (!result) return [];
    if (logFilter === "all") return result.logs;
    return result.logs.filter((entry) => entry.level === logFilter);
  }, [result, logFilter]);

  return (
    <div className="space-y-4">
      {(modelDetail || canLoadRecords) && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/20 p-2.5">
          {modelDetail && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="script-test-autofill-btn"
              onClick={handleAutoFill}
            >
              <Sparkles className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
              {t("builder.scripts.debugger.autofillButton")}
            </Button>
          )}

          {canLoadRecords && (
            <div className="flex flex-wrap items-center gap-2">
              <Database className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              <Label htmlFor="script-test-load-record-select" className="sr-only">
                {t("builder.scripts.debugger.loadRecordLabel")}
              </Label>
              <select
                id="script-test-load-record-select"
                data-testid="script-test-load-record-select"
                aria-label={t("builder.scripts.debugger.loadRecordLabel")}
                value={selectedRecordId}
                disabled={loadingRecords || sampleRecords.length === 0}
                onChange={(e) => handleLoadRecord(e.target.value)}
                className="flex h-8 rounded-md border border-input bg-background px-2.5 py-1 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60"
              >
                <option value="">
                  {loadingRecords
                    ? t("builder.scripts.debugger.loadingRecords")
                    : sampleRecords.length === 0
                      ? t("builder.scripts.debugger.noRecordsFound")
                      : t("builder.scripts.debugger.loadRecordPlaceholder")}
                </option>
                {sampleRecords.map((rec) => (
                  <option key={rec.id} value={rec.id}>
                    {formatRecordOptionLabel(rec)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="script-test-record">{t("builder.scripts.test.recordLabel")}</Label>
          <textarea
            id="script-test-record"
            dir="ltr"
            rows={6}
            value={recordJson}
            onChange={(e) => setRecordJson(e.target.value)}
            className="w-full rounded-md border border-input bg-background p-2 font-mono text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="script-test-previous">{t("builder.scripts.test.previousLabel")}</Label>
          <textarea
            id="script-test-previous"
            dir="ltr"
            rows={6}
            value={previousJson}
            onChange={(e) => setPreviousJson(e.target.value)}
            placeholder="{}"
            className="w-full rounded-md border border-input bg-background p-2 font-mono text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
        </div>
      </div>

      {validationError && (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {validationError}
        </div>
      )}

      {apiError && (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {apiError}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={() => void handleRun()} disabled={running}>
          <Play className="me-2 h-4 w-4" aria-hidden="true" />
          {running ? t("builder.scripts.test.running") : t("builder.scripts.test.runButton")}
        </Button>
        <span className="text-xs text-muted-foreground">
          {t("builder.scripts.test.unsavedHint")}
        </span>
      </div>

      {history.length > 0 && (
        <div
          data-testid="script-test-history"
          className="space-y-1.5 rounded-md border border-border bg-muted/20 p-3"
        >
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("builder.scripts.debugger.historyHeading")}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {history.map((entry, idx) => (
              <Button
                key={entry.id}
                type="button"
                size="sm"
                variant={result === entry.result ? "default" : "outline"}
                className="h-7 px-2 text-xs"
                data-testid={`script-test-history-item-${idx}`}
                onClick={() => {
                  setResult(entry.result);
                  setLastRunInput(entry.recordSnapshot);
                  setRecordJson(JSON.stringify(entry.recordSnapshot, null, 2));
                }}
              >
                <span className="me-1.5 font-mono">{entry.timestamp}</span>
                <span className="me-1.5 uppercase">{entry.result.status}</span>
                <span>
                  {t("builder.scripts.debugger.durationShort", { ms: entry.result.durationMs })}
                </span>
              </Button>
            ))}
          </div>
        </div>
      )}

      {result && (
        <div
          data-testid="script-test-result"
          className="space-y-3 rounded-md border border-border bg-muted/30 p-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={result.status === "ok" ? "default" : "outline"}
              className={
                result.status === "ok"
                  ? undefined
                  : "border-destructive/40 bg-destructive/10 text-destructive"
              }
            >
              {result.status}
            </Badge>
            <span className="text-xs text-muted-foreground">
              {t("builder.scripts.test.duration", { ms: result.durationMs })}
            </span>
          </div>

          {result.errorMessage && (
            <div className="rounded border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
              {result.errorCode ? `[${result.errorCode}] ` : ""}
              {result.errorMessage}
            </div>
          )}

          {result.fieldErrors && result.fieldErrors.length > 0 && (
            <ul className="space-y-1 text-xs text-destructive">
              {result.fieldErrors.map((fe, idx) => (
                <li key={idx}>
                  {fe.field ? `${fe.field}: ` : ""}
                  {fe.message}
                </li>
              ))}
            </ul>
          )}

          {diffEntries.length > 0 && (
            <div className="space-y-1.5" data-testid="script-test-diff-table">
              <div className="text-xs font-medium text-muted-foreground">
                {t("builder.scripts.debugger.diffHeading")}
              </div>
              <div className="overflow-x-auto rounded border border-border bg-background">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-border bg-muted/40 text-start">
                      <th className="px-2.5 py-1.5 text-start font-medium">
                        {t("builder.scripts.debugger.diffColField")}
                      </th>
                      <th className="px-2.5 py-1.5 text-start font-medium">
                        {t("builder.scripts.debugger.diffColChange")}
                      </th>
                      <th className="px-2.5 py-1.5 text-start font-medium">
                        {t("builder.scripts.debugger.diffColBefore")}
                      </th>
                      <th className="px-2.5 py-1.5 text-start font-medium">
                        {t("builder.scripts.debugger.diffColAfter")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {diffEntries.map((entry) => (
                      <tr key={entry.field} className="border-b border-border/60 last:border-b-0">
                        <td dir="ltr" className="px-2.5 py-1.5 font-mono text-start">
                          {entry.field}
                        </td>
                        <td className="px-2.5 py-1.5">
                          <Badge variant="outline" className={diffBadgeClass(entry.kind)}>
                            {t(`builder.scripts.debugger.diffKinds.${entry.kind}`)}
                          </Badge>
                        </td>
                        <td
                          dir="ltr"
                          className="px-2.5 py-1.5 font-mono text-muted-foreground text-start"
                        >
                          {formatDiffValue(entry.before)}
                        </td>
                        <td dir="ltr" className="px-2.5 py-1.5 font-mono text-start">
                          {formatDiffValue(entry.after)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {result.result !== null && result.result !== undefined && (
            <div className="space-y-1">
              <div className="text-xs font-medium text-muted-foreground">
                {t("builder.scripts.test.returnValue")}
              </div>
              <pre
                dir="ltr"
                className="overflow-x-auto rounded border border-border bg-background p-2 font-mono text-xs text-start"
              >
                {JSON.stringify(result.result, null, 2)}
              </pre>
            </div>
          )}

          {result.fieldOverrides && Object.keys(result.fieldOverrides).length > 0 && (
            <div className="space-y-1" data-testid="script-test-field-overrides">
              <div className="text-xs font-medium text-muted-foreground">
                {t("builder.scripts.test.fieldOverridesHeading")}
              </div>
              <pre
                dir="ltr"
                className="overflow-x-auto rounded border border-border bg-background p-2 font-mono text-xs text-start"
              >
                {JSON.stringify(result.fieldOverrides, null, 2)}
              </pre>
            </div>
          )}

          {result.uiEffects && result.uiEffects.length > 0 && (
            <div className="space-y-1" data-testid="script-test-ui-effects">
              <div className="text-xs font-medium text-muted-foreground">
                {t("builder.scripts.test.uiEffectsHeading")}
              </div>
              <ul dir="ltr" className="space-y-1 font-mono text-xs text-start">
                {result.uiEffects.map((effect, idx) => (
                  <li key={idx} className="rounded bg-background px-2 py-1">
                    <span className="font-semibold uppercase">{formatLogTag(effect.type)}</span>{" "}
                    {JSON.stringify(effect)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-medium text-muted-foreground">
                {t("builder.scripts.test.logsHeading")}
              </div>
              <div
                className="flex flex-wrap items-center gap-1"
                role="group"
                aria-label={t("builder.scripts.debugger.logFilterLabel")}
              >
                {LOG_LEVELS.map((level) => (
                  <Button
                    key={level}
                    type="button"
                    size="sm"
                    variant={logFilter === level ? "default" : "outline"}
                    className="h-6 px-2 text-[11px]"
                    data-testid={`script-test-log-filter-${level}`}
                    onClick={() => setLogFilter(level)}
                  >
                    {t(`builder.scripts.debugger.logLevels.${level}`)}
                  </Button>
                ))}
              </div>
            </div>
            {filteredLogs.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t("builder.scripts.test.noLogs")}</p>
            ) : (
              <ul dir="ltr" className="space-y-1 font-mono text-xs text-start">
                {filteredLogs.map((entry, idx) => (
                  <li key={idx} className="rounded bg-background px-2 py-1">
                    <span className="font-semibold uppercase">{formatLogTag(entry.level)}</span>{" "}
                    {entry.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
