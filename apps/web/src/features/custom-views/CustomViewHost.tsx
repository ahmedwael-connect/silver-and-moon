import {
  CustomViewRpcRequestSchema,
  CustomViewRuntimeErrorMessageSchema,
  type FilterNode,
  type RuntimeCustomViewDto,
} from "@erp/shared";
import { AlertTriangle, X } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useCompany } from "@/features/companies/CompanyContext";
import { executeModelAction, executeRecordAction } from "@/lib/api/actions";
import {
  createRecord,
  deleteRecord,
  fetchRecord,
  fetchRecordList,
  updateRecord,
} from "@/lib/api/data";
import { buildCustomViewSrcDoc, type CustomViewContext } from "./sandbox-doc";

export function isSafeRelativeAppPath(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/")) return false;
  if (trimmed.startsWith("//")) return false;
  if (trimmed.includes("\\")) return false;
  const schemeProbe = trimmed.slice(0, 16).toLowerCase();
  if (
    schemeProbe.includes("javascript:") ||
    schemeProbe.includes("data:") ||
    schemeProbe.includes("vbscript:")
  ) {
    return false;
  }
  const beforeQuery = trimmed.split(/[?#]/, 1)[0] ?? trimmed;
  if (beforeQuery.includes(":")) return false;
  return true;
}

function createChannelId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `ch_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
}

function getCurrentTheme(): "light" | "dark" {
  if (typeof document === "undefined") return "light";
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

function extractErrorDetails(err: unknown): { code: string; message: string } {
  if (err && typeof err === "object") {
    const rec = err as { code?: unknown; message?: unknown };
    const code = typeof rec.code === "string" && rec.code.length > 0 ? rec.code : "RPC_ERROR";
    const message =
      typeof rec.message === "string" && rec.message.length > 0 ? rec.message : "Request failed";
    return { code, message };
  }
  return { code: "RPC_ERROR", message: String(err) };
}

export interface CustomViewRpcLogEntry {
  id: string;
  timestamp: string;
  method: string;
  status: "ok" | "error" | "simulated";
  durationMs: number;
  summary: string;
}

const MUTATING_RPC_METHODS = new Set(["data.create", "data.update", "data.delete", "actions.run"]);

function summarizeRpcParams(method: string, params: Record<string, unknown>): string {
  const model = typeof params.model === "string" ? params.model : "";
  const id = typeof params.id === "string" ? params.id : "";
  const actionName = typeof params.actionName === "string" ? params.actionName : "";
  if (method === "actions.run") {
    return `${model}.${actionName}${id ? ` (${id})` : ""}`;
  }
  if (method === "ui.toast") {
    return typeof params.message === "string" ? params.message : "";
  }
  if (method === "ui.navigate") {
    return typeof params.to === "string" ? params.to : "";
  }
  if (model && id) return `${model}/${id}`;
  if (model) return model;
  return method;
}

export interface CustomViewHostProps {
  view: RuntimeCustomViewDto;
  className?: string;
  readOnlyPreview?: boolean;
  onRpcEvent?: (entry: CustomViewRpcLogEntry) => void;
}

export function CustomViewHost({
  view,
  className,
  readOnlyPreview = false,
  onRpcEvent,
}: CustomViewHostProps): ReactElement {
  const { t, i18n } = useTranslation();
  const { company } = useCompany();
  const navigate = useNavigate();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const readOnlyPreviewRef = useRef(readOnlyPreview);
  readOnlyPreviewRef.current = readOnlyPreview;
  const onRpcEventRef = useRef(onRpcEvent);
  onRpcEventRef.current = onRpcEvent;

  const channelRef = useRef<{ key: string; id: string } | null>(null);
  const viewKey = `${view.id}:${view.revision}`;
  if (channelRef.current === null || channelRef.current.key !== viewKey) {
    channelRef.current = { key: viewKey, id: createChannelId() };
  }
  const channelId = channelRef.current.id;

  const locale = i18n.resolvedLanguage ?? i18n.language ?? "en";
  const dir: "ltr" | "rtl" =
    typeof i18n.dir === "function"
      ? i18n.dir(locale) === "rtl"
        ? "rtl"
        : "ltr"
      : locale.toLowerCase().startsWith("ar")
        ? "rtl"
        : "ltr";
  const theme = getCurrentTheme();

  const context: CustomViewContext = useMemo(
    () => ({
      companyCode: company.code,
      companyId: company.id,
      appApiName: view.appApiName,
      viewName: view.apiName,
      locale,
      dir,
      theme,
    }),
    [company.code, company.id, view.appApiName, view.apiName, locale, dir, theme],
  );

  const srcDoc = useMemo(
    () =>
      buildCustomViewSrcDoc({
        view,
        channelId,
        context,
        dir,
        theme,
      }),
    [view, channelId, context, dir, theme],
  );

  useEffect(() => {
    setRuntimeError(null);
  }, [view.id, view.revision]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent<unknown>): void => {
      const iframeWindow = iframeRef.current?.contentWindow;
      if (!iframeWindow || event.source !== iframeWindow) {
        return;
      }

      const errorParsed = CustomViewRuntimeErrorMessageSchema.safeParse(event.data);
      if (errorParsed.success) {
        if (errorParsed.data.channelId !== channelId) {
          return;
        }
        setRuntimeError(errorParsed.data.message);
        return;
      }

      const reqParsed = CustomViewRpcRequestSchema.safeParse(event.data);
      if (!reqParsed.success) {
        return;
      }
      const req = reqParsed.data;
      if (req.channelId !== channelId) {
        return;
      }

      const respond = (
        ok: boolean,
        result?: unknown,
        error?: { code: string; message: string },
      ): void => {
        iframeWindow.postMessage(
          {
            type: "sm:rpc:response",
            channelId,
            requestId: req.requestId,
            ok,
            ...(ok ? { result } : { error }),
          },
          "*",
        );
      };

      const params = req.params ?? {};
      const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
      const summary = summarizeRpcParams(req.method, params);
      const emitLog = (status: CustomViewRpcLogEntry["status"], customSummary?: string): void => {
        const elapsed =
          (typeof performance !== "undefined" ? performance.now() : Date.now()) - startedAt;
        onRpcEventRef.current?.({
          id: `${req.requestId}_${Date.now()}`,
          timestamp: new Date().toISOString(),
          method: req.method,
          status,
          durationMs: Math.max(0, Math.round(elapsed)),
          summary: customSummary ?? summary,
        });
      };

      if (readOnlyPreviewRef.current && MUTATING_RPC_METHODS.has(req.method)) {
        const mockResult = { simulated: true, id: "preview_mock" };
        emitLog("simulated", `${summary} (simulated)`);
        respond(true, mockResult);
        return;
      }

      const dispatch = async (): Promise<unknown> => {
        switch (req.method) {
          case "data.list": {
            const model = typeof params.model === "string" ? params.model : "";
            if (!model) throw new Error("Missing model name");
            const limit =
              typeof params.limit === "number" && Number.isFinite(params.limit) ? params.limit : 50;
            const offset =
              typeof params.offset === "number" && Number.isFinite(params.offset)
                ? params.offset
                : 0;
            const sort = typeof params.sort === "string" ? params.sort : undefined;
            const q = typeof params.q === "string" ? params.q : undefined;
            const filter =
              params.filter && typeof params.filter === "object"
                ? (params.filter as FilterNode)
                : undefined;
            const fields = Array.isArray(params.fields)
              ? params.fields.filter((f): f is string => typeof f === "string")
              : undefined;
            return fetchRecordList({
              companyId: company.id,
              app: view.appApiName,
              model,
              limit,
              offset,
              ...(sort !== undefined ? { sort } : {}),
              ...(q !== undefined ? { q } : {}),
              ...(filter !== undefined ? { filter } : {}),
              ...(fields !== undefined ? { fields } : {}),
            });
          }
          case "data.get": {
            const model = typeof params.model === "string" ? params.model : "";
            const id = typeof params.id === "string" ? params.id : "";
            if (!model || !id) throw new Error("Missing model or record id");
            return fetchRecord({
              companyId: company.id,
              app: view.appApiName,
              model,
              id,
            });
          }
          case "data.create": {
            const model = typeof params.model === "string" ? params.model : "";
            const payload =
              params.payload && typeof params.payload === "object"
                ? (params.payload as Record<string, unknown>)
                : {};
            if (!model) throw new Error("Missing model name");
            return createRecord({
              companyId: company.id,
              app: view.appApiName,
              model,
              payload,
            });
          }
          case "data.update": {
            const model = typeof params.model === "string" ? params.model : "";
            const id = typeof params.id === "string" ? params.id : "";
            const payload =
              params.payload && typeof params.payload === "object"
                ? (params.payload as Record<string, unknown>)
                : {};
            if (!model || !id) throw new Error("Missing model or record id");
            const ifMatch = typeof params.ifMatch === "string" ? params.ifMatch : undefined;
            return updateRecord({
              companyId: company.id,
              app: view.appApiName,
              model,
              id,
              payload,
              ...(ifMatch !== undefined ? { ifMatch } : {}),
            });
          }
          case "data.delete": {
            const model = typeof params.model === "string" ? params.model : "";
            const id = typeof params.id === "string" ? params.id : "";
            if (!model || !id) throw new Error("Missing model or record id");
            await deleteRecord({
              companyId: company.id,
              app: view.appApiName,
              model,
              id,
            });
            return { deleted: true };
          }
          case "actions.run": {
            const model = typeof params.model === "string" ? params.model : "";
            const actionName = typeof params.actionName === "string" ? params.actionName : "";
            if (!model || !actionName) throw new Error("Missing model or actionName");
            const id = typeof params.id === "string" ? params.id : undefined;
            const input =
              params.input && typeof params.input === "object"
                ? (params.input as Record<string, unknown>)
                : undefined;
            if (id) {
              return executeRecordAction({
                companyId: company.id,
                app: view.appApiName,
                model,
                id,
                actionName,
                ...(input !== undefined ? { input: { payload: input } } : {}),
              });
            }
            return executeModelAction({
              companyId: company.id,
              app: view.appApiName,
              model,
              actionName,
              ...(input !== undefined ? { input: { payload: input } } : {}),
            });
          }
          case "ui.toast": {
            const message = typeof params.message === "string" ? params.message : "";
            const variant = typeof params.variant === "string" ? params.variant : "info";
            if (variant === "success") toast.success(message);
            else if (variant === "error") toast.error(message);
            else if (variant === "warning") toast.warning(message);
            else toast.info(message);
            return { shown: true };
          }
          case "ui.navigate": {
            const to = typeof params.to === "string" ? params.to : "";
            if (!isSafeRelativeAppPath(to)) {
              throw new Error("Navigation blocked: only safe relative paths are allowed");
            }
            void navigate(to);
            return { navigated: true, to };
          }
        }
      };

      void dispatch()
        .then((res) => {
          emitLog("ok");
          respond(true, res);
        })
        .catch((err) => {
          const details = extractErrorDetails(err);
          emitLog("error", `${summary}: ${details.message}`);
          respond(false, undefined, details);
        });
    };

    window.addEventListener("message", handleMessage);
    return () => {
      window.removeEventListener("message", handleMessage);
    };
  }, [channelId, company.id, navigate, view.appApiName]);

  return (
    <div className={className ?? "flex h-full min-h-[480px] w-full flex-col gap-2"}>
      {runtimeError ? (
        <div
          role="alert"
          data-testid="custom-view-runtime-error"
          className="flex items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {t("customViews.runtimeError", { message: runtimeError })}
            </span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-6 w-6 shrink-0"
            aria-label={t("customViews.dismissError")}
            onClick={() => setRuntimeError(null)}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      ) : null}

      <iframe
        ref={iframeRef}
        title={view.label}
        data-testid="custom-view-iframe"
        sandbox="allow-scripts"
        srcDoc={srcDoc}
        className="h-full min-h-[480px] w-full flex-1 rounded-md border border-border bg-card"
      />
    </div>
  );
}
