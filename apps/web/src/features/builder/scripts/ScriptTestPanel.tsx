import type { DryRunScriptResult } from "@erp/shared";
import { Play } from "lucide-react";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { dryRunScript } from "@/lib/api/scripts";
import { ApiError } from "@/lib/errors";
import { parseSampleJsonObject } from "./script-editor-helpers";

export interface ScriptTestPanelProps {
  scriptId: string;
  sourceTs: string;
}

function formatLogTag(level: string): string {
  return `[${level}]`;
}

export function ScriptTestPanel({ scriptId, sourceTs }: ScriptTestPanelProps): ReactElement {
  const { t } = useTranslation();
  const [recordJson, setRecordJson] = useState("{}");
  const [previousJson, setPreviousJson] = useState("");
  const [running, setRunning] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [result, setResult] = useState<DryRunScriptResult | null>(null);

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

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="script-test-record">{t("builder.scripts.test.recordLabel")}</Label>
          <textarea
            id="script-test-record"
            dir="ltr"
            rows={5}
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
            rows={5}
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

      <div className="flex items-center gap-3">
        <Button type="button" onClick={() => void handleRun()} disabled={running}>
          <Play className="me-2 h-4 w-4" aria-hidden="true" />
          {running ? t("builder.scripts.test.running") : t("builder.scripts.test.runButton")}
        </Button>
        <span className="text-xs text-muted-foreground">
          {t("builder.scripts.test.unsavedHint")}
        </span>
      </div>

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

          {result.result !== null && result.result !== undefined && (
            <div className="space-y-1">
              <div className="text-xs font-medium text-muted-foreground">
                {t("builder.scripts.test.returnValue")}
              </div>
              <pre
                dir="ltr"
                className="overflow-x-auto rounded border border-border bg-background p-2 font-mono text-xs"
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
                className="overflow-x-auto rounded border border-border bg-background p-2 font-mono text-xs"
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
              <ul dir="ltr" className="space-y-1 font-mono text-xs">
                {result.uiEffects.map((effect, idx) => (
                  <li key={idx} className="rounded bg-background px-2 py-1">
                    <span className="font-semibold uppercase">{formatLogTag(effect.type)}</span>{" "}
                    {JSON.stringify(effect)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-1">
            <div className="text-xs font-medium text-muted-foreground">
              {t("builder.scripts.test.logsHeading")}
            </div>
            {result.logs.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t("builder.scripts.test.noLogs")}</p>
            ) : (
              <ul dir="ltr" className="space-y-1 font-mono text-xs">
                {result.logs.map((entry, idx) => (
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
