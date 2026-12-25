import { parentPort, workerData } from "node:worker_threads";
import {
  calendarAddDays,
  calendarAddMonths,
  calendarDiffDays,
  calendarTodayUtc,
  type DynamicFieldOverride,
  type FilterNode,
  FilterNodeSchema,
  LATEST_SDK_VERSION,
  PLATFORM_VERSION,
  type ScriptFieldError,
  type ScriptLogItem,
  type ScriptRunStatus,
  type SdkVersion,
  type UiEffect,
} from "@erp/shared";
import { getQuickJS, type QuickJSWASMModule } from "quickjs-emscripten";
import type { SandboxCompatNotice } from "../compat/service.js";
import { formatAndRedactLogArgs, MAX_LOG_ENTRIES } from "./redact.js";
import { SANDBOX_DECIMAL_JS } from "./sandbox-decimal.js";

function isSafeRelativeAppPath(path: string): boolean {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) {
    return false;
  }
  for (let i = 0; i < path.length; i += 1) {
    const code = path.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return false;
    }
  }
  const firstSlash = path.indexOf("/");
  if (firstSlash > 0 && path.slice(0, firstSlash).includes(":")) {
    return false;
  }
  return true;
}

export interface SandboxWorkerData {
  compiledJs: string;
  ctxJson: string;
  nowIso: string;
  timeoutMs: number;
  memoryLimitBytes: number;
  maxStackSizeBytes: number;
  sab: SharedArrayBuffer | null;
  sdkVersion?: SdkVersion;
  platformVersion?: string;
}

export type WorkerInboundMessage = {
  type: "execute";
  id: number;
  data: SandboxWorkerData;
};

export interface SandboxWorkerBootData {
  poolMode?: boolean;
}

export interface SandboxWorkerResult {
  status: ScriptRunStatus;
  result: unknown;
  logs: ScriptLogItem[];
  durationMs: number;
  errorCode: string | null;
  errorMessage: string | null;
  errorStatusCode?: number;
  fieldErrors?: ScriptFieldError[];
  uiEffects?: UiEffect[];
  fieldOverrides?: Record<string, DynamicFieldOverride>;
  compatNotices?: SandboxCompatNotice[];
}

const ABORT_PREFIX = "__SM_ABORT__:";
const HOST_ERR_PREFIX = "__HOST_ERR__:";

function parseHostErrorPayload(message: string): {
  code: string;
  message: string;
  statusCode: number;
  fieldErrors?: ScriptFieldError[];
} | null {
  const idx = message.indexOf(HOST_ERR_PREFIX);
  if (idx === -1) {
    return null;
  }
  const raw = message.slice(idx + HOST_ERR_PREFIX.length);
  try {
    const parsed = JSON.parse(raw) as {
      code?: unknown;
      message?: unknown;
      statusCode?: unknown;
      details?: unknown;
    };
    return {
      code: typeof parsed.code === "string" && parsed.code ? parsed.code : "SCRIPT_RUNTIME_ERROR",
      message: typeof parsed.message === "string" ? parsed.message : "Host bridge call failed",
      statusCode: typeof parsed.statusCode === "number" ? parsed.statusCode : 400,
      ...(Array.isArray(parsed.details)
        ? { fieldErrors: parsed.details as ScriptFieldError[] }
        : {}),
    };
  } catch {
    return null;
  }
}

function parseAbortPayload(message: string): {
  code: string;
  message: string;
  fieldErrors?: ScriptFieldError[];
} | null {
  const idx = message.indexOf(ABORT_PREFIX);
  if (idx === -1) {
    return null;
  }
  const raw = message.slice(idx + ABORT_PREFIX.length);
  try {
    const parsed = JSON.parse(raw) as {
      code?: unknown;
      message?: unknown;
      fieldErrors?: unknown;
    };
    return {
      code: typeof parsed.code === "string" && parsed.code ? parsed.code : "SCRIPT_ABORTED",
      message: typeof parsed.message === "string" ? parsed.message : "Script aborted",
      ...(Array.isArray(parsed.fieldErrors)
        ? { fieldErrors: parsed.fieldErrors as ScriptFieldError[] }
        : {}),
    };
  } catch {
    return { code: "SCRIPT_ABORTED", message: "Script aborted" };
  }
}

async function runInvocation(
  QuickJS: QuickJSWASMModule,
  data: SandboxWorkerData,
  emitResult: (payload: SandboxWorkerResult) => void,
  emitHostCall: (method: string, argsJson: string) => void,
): Promise<void> {
  const startedAt = Date.now();
  let deadline = startedAt + data.timeoutMs;
  const logs: ScriptLogItem[] = [];
  const uiEffects: UiEffect[] = [];
  const MAX_UI_EFFECTS = 20;
  const effectiveSdkVersion: SdkVersion = data.sdkVersion ?? LATEST_SDK_VERSION;
  const effectivePlatformVersion: string = data.platformVersion ?? PLATFORM_VERSION;
  const isLegacySdk = effectiveSdkVersion !== "2.0";
  const compatNotices: SandboxCompatNotice[] = [];
  const seenNoticeCodes = new Set<string>();
  const recordCompatNotice = (
    code: string,
    message: string,
    severity: "info" | "warning" = "warning",
  ): void => {
    if (seenNoticeCodes.has(code)) return;
    seenNoticeCodes.add(code);
    compatNotices.push({ code, message, severity });
  };

  const runtime = QuickJS.newRuntime();
  runtime.setMemoryLimit(data.memoryLimitBytes);
  runtime.setMaxStackSize(data.maxStackSizeBytes);
  runtime.setInterruptHandler(() => Date.now() > deadline);

  const vm = runtime.newContext();

  try {
    // 1. Inject exact BigInt-backed Decimal into QuickJS global scope
    const decRes = vm.evalCode(SANDBOX_DECIMAL_JS, "decimal.js");
    if (decRes.error) {
      const errDump = vm.dump(decRes.error);
      decRes.error.dispose();
      throw new Error(`Failed to initialize Decimal in sandbox: ${JSON.stringify(errDump)}`);
    }
    decRes.value.dispose();

    // 2. Inject log object (capped + secret-redacted)
    const logObj = vm.newObject();
    for (const level of ["info", "warn", "error"] as const) {
      const fn = vm.newFunction(level, (...handles) => {
        if (logs.length >= MAX_LOG_ENTRIES) {
          return;
        }
        const rawArgs = handles.map((h) => vm.dump(h) as unknown);
        logs.push({
          level,
          message: formatAndRedactLogArgs(rawArgs),
        });
      });
      vm.setProp(logObj, level, fn);
      fn.dispose();
    }

    // 3. Inject abort(code, message, fieldErrors?) — also tolerates 1-arg abort(message)
    const abortFn = vm.newFunction("abort", (codeH, msgH, fieldErrorsH) => {
      const firstVal = vm.dump(codeH);
      const secondVal = msgH ? vm.dump(msgH) : undefined;
      const hasMessage = secondVal !== undefined && secondVal !== null;
      const code = hasMessage ? String(firstVal ?? "SCRIPT_ABORTED") : "SCRIPT_ABORTED";
      const message = hasMessage ? String(secondVal) : String(firstVal ?? "Script aborted");
      const fieldErrors = fieldErrorsH ? (vm.dump(fieldErrorsH) as unknown) : undefined;
      const payload = JSON.stringify({
        code,
        message,
        ...(Array.isArray(fieldErrors) ? { fieldErrors } : {}),
      });
      throw new Error(`${ABORT_PREFIX}${payload}`);
    });

    // 4. Inject synchronous __hostCall(method, argsJson) via SharedArrayBuffer + Atomics.wait
    const hostCallFn = vm.newFunction("__hostCall", (methodH, argsJsonH) => {
      if (!data.sab || !parentPort) {
        throw new Error("Host bridge is not enabled in this execution context");
      }
      const method = String(vm.dump(methodH) ?? "");
      const argsJson = argsJsonH ? String(vm.dump(argsJsonH) ?? "null") : "null";
      const hostStart = Date.now();

      const ctrl = new Int32Array(data.sab, 0, 2);
      const dataBytes = new Uint8Array(data.sab, 8);
      Atomics.store(ctrl, 0, 0);
      Atomics.store(ctrl, 1, 0);

      emitHostCall(method, argsJson);
      const waitStatus = Atomics.wait(ctrl, 0, 0, 15_000);
      deadline += Date.now() - hostStart;
      if (waitStatus === "timed-out") {
        throw new Error("Host bridge call timed out");
      }

      const status = Atomics.load(ctrl, 0);
      const byteLength = Atomics.load(ctrl, 1);
      const text = Buffer.from(dataBytes.subarray(0, byteLength)).toString("utf8");

      if (status !== 1) {
        throw new Error(text || "Host bridge call failed");
      }
      return vm.newString(text);
    });

    const emitCompatNoticeFn = vm.newFunction(
      "__emitCompatNotice",
      (codeH, messageH, severityH) => {
        const code = String(vm.dump(codeH) ?? "");
        const message = String(vm.dump(messageH) ?? "");
        const sevRaw = String(vm.dump(severityH) ?? "warning");
        const severity = sevRaw === "info" ? "info" : "warning";
        if (code && message) {
          recordCompatNotice(code, message, severity);
        }
      },
    );

    // 5. Build frozen synchronous db SDK inside QuickJS backed by __hostCall
    const dbBuilderRes = vm.evalCode(
      `
      (function(__hostCall, isLegacySdk, __emitCompatNotice) {
        "use strict";
        function callHost(method, args) {
          try {
            var raw = __hostCall(method, JSON.stringify(args));
            return JSON.parse(raw);
          } catch (err) {
            var msg = err && typeof err.message === "string" ? err.message : String(err);
            var prefix = "${HOST_ERR_PREFIX}";
            var idx = msg.indexOf(prefix);
            if (idx !== -1) {
              var jsonStr = msg.slice(idx + prefix.length);
              var e = new Error(prefix + jsonStr);
              try {
                var parsed = JSON.parse(jsonStr);
                if (parsed && typeof parsed.code === "string") {
                  e.code = parsed.code;
                }
                if (parsed && typeof parsed.statusCode === "number") {
                  e.statusCode = parsed.statusCode;
                }
                if (parsed && Array.isArray(parsed.details)) {
                  e.details = parsed.details;
                }
              } catch (_) {}
              throw e;
            }
            throw err;
          }
        }
        var dbApi = {
          get: function(app, model, id) {
            return callHost("db.get", { app: app, model: model, id: id });
          },
          getMany: function(app, model, ids) {
            return callHost("db.getMany", { app: app, model: model, ids: ids });
          },
          query: function(app, model, options) {
            return callHost("db.query", { app: app, model: model, options: options || {} });
          },
          create: function(app, model, data) {
            return callHost("db.create", { app: app, model: model, data: data });
          },
          update: function(app, model, id, data) {
            return callHost("db.update", { app: app, model: model, id: id, data: data });
          },
          delete: function(app, model, id) {
            return callHost("db.delete", { app: app, model: model, id: id });
          },
          count: function(app, model, filter) {
            return callHost("db.count", { app: app, model: model, filter: filter });
          },
          aggregate: function(app, model, options) {
            return callHost("db.aggregate", { app: app, model: model, options: options || {} });
          },
          bulkUpdate: function(app, model, updates) {
            return callHost("db.bulkUpdate", { app: app, model: model, updates: updates });
          },
          getLines: function(app, model, foreignKeyField, parentId, options) {
            return callHost("db.getLines", {
              app: app,
              model: model,
              foreignKeyField: foreignKeyField,
              parentId: parentId,
              options: options || {}
            });
          },
          _seqNext: function(name) {
            return callHost("seq.next", { name: name });
          },
          _jobsEnqueue: function(scriptName, payload, options) {
            return callHost("jobs.enqueue", {
              scriptName: scriptName,
              payload: payload || {},
              options: options || {}
            });
          },
          _notifySend: function(input) {
            return callHost("notify.send", input || {});
          },
          _notifyEmail: function(input) {
            return callHost("notify.email", input || {});
          },
          _notifySendTemplate: function(input) {
            return callHost("notify.sendTemplate", input || {});
          },
          _secretsGet: function(name) {
            return callHost("secrets.get", { name: name });
          },
          _httpFetch: function(url, options) {
            return callHost("http.fetch", { url: url, options: options || {} });
          },
          _settingsGet: function(key, modelSlug) {
            return callHost("settings.get", { key: key, modelSlug: modelSlug });
          },
          _currencyBase: function() {
            return callHost("currency.base", {});
          },
          _currencyRate: function(code, date) {
            return callHost("currency.rate", { code: code, date: date });
          },
          _currencyConvert: function(amount, from, to, date) {
            return callHost("currency.convert", { amount: amount, from: from, to: to, date: date });
          },
          _ledgerReverse: function(args) {
            return callHost("ledger.reverse", args);
          },
          _docConvert: function(args) {
            return callHost("doc.convert", args);
          },
          _portalCreateLink: function(args) {
            return callHost("portal.createLink", args);
          }
        };
        if (isLegacySdk) {
          dbApi.find = function(app, model, options) {
            __emitCompatNotice(
              "SHIM_DB_FIND",
              "db.find() is deprecated in SDK 2.0; use db.query() instead",
              "warning"
            );
            return callHost("db.query", { app: app, model: model, options: options || {} });
          };
        }
        return Object.freeze(dbApi);
      })
      `,
      "db-sdk.js",
    );
    if (dbBuilderRes.error) {
      const errDump = vm.dump(dbBuilderRes.error);
      dbBuilderRes.error.dispose();
      throw new Error(`Failed to initialize db SDK: ${JSON.stringify(errDump)}`);
    }
    const dbCallRes = vm.callFunction(dbBuilderRes.value, vm.undefined, [
      hostCallFn,
      isLegacySdk ? vm.true : vm.false,
      emitCompatNoticeFn,
    ]);
    emitCompatNoticeFn.dispose();
    dbBuilderRes.value.dispose();
    if (dbCallRes.error) {
      const errDump = vm.dump(dbCallRes.error);
      dbCallRes.error.dispose();
      throw new Error(`Failed to instantiate db SDK: ${JSON.stringify(errDump)}`);
    }
    const dbObj = dbCallRes.value;

    // 5b. Build frozen ui SDK inside QuickJS
    const uiObj = vm.newObject();
    const fieldOverrides: Record<string, DynamicFieldOverride> = {};
    const MAX_OVERRIDE_FIELDS = 50;
    const pushUiEffect = (effect: UiEffect): void => {
      if (uiEffects.length < MAX_UI_EFFECTS) {
        uiEffects.push(effect);
      }
    };
    const mergeFieldOverride = (field: string, patch: Partial<DynamicFieldOverride>): void => {
      if (!field) return;
      if (!(field in fieldOverrides) && Object.keys(fieldOverrides).length >= MAX_OVERRIDE_FIELDS) {
        return;
      }
      fieldOverrides[field] = {
        ...fieldOverrides[field],
        ...patch,
      };
    };

    const uiToastFn = vm.newFunction("toast", (msgH, varH) => {
      const message = String(vm.dump(msgH) ?? "");
      const rawVar = varH ? vm.dump(varH) : undefined;
      const variant =
        rawVar === "info" || rawVar === "success" || rawVar === "warning" || rawVar === "error"
          ? rawVar
          : undefined;
      if (message.length > 0) {
        pushUiEffect({ type: "toast", message, ...(variant ? { variant } : {}) });
      }
    });
    vm.setProp(uiObj, "toast", uiToastFn);
    uiToastFn.dispose();

    const uiNavigateFn = vm.newFunction("navigate", (pathH) => {
      const path = String(vm.dump(pathH) ?? "");
      if (!isSafeRelativeAppPath(path)) {
        throw new Error(
          "Unsafe navigate path: must be a relative application path starting with '/'",
        );
      }
      pushUiEffect({ type: "navigate", path });
    });
    vm.setProp(uiObj, "navigate", uiNavigateFn);
    uiNavigateFn.dispose();

    const uiRefreshFn = vm.newFunction("refresh", () => {
      pushUiEffect({ type: "refresh" });
    });
    vm.setProp(uiObj, "refresh", uiRefreshFn);
    uiRefreshFn.dispose();

    const uiHighlightFn = vm.newFunction("highlightField", (fieldH, msgH) => {
      const field = String(vm.dump(fieldH) ?? "");
      const rawMsg = msgH ? vm.dump(msgH) : undefined;
      const message = typeof rawMsg === "string" && rawMsg.length > 0 ? rawMsg : undefined;
      if (field.length > 0) {
        pushUiEffect({ type: "highlightField", field, ...(message ? { message } : {}) });
      }
    });
    vm.setProp(uiObj, "highlightField", uiHighlightFn);
    uiHighlightFn.dispose();

    const uiConfirmFn = vm.newFunction("confirm", (titleH, msgH) => {
      const title = String(vm.dump(titleH) ?? "");
      const message = String(vm.dump(msgH) ?? "");
      if (title.length > 0 && message.length > 0) {
        pushUiEffect({ type: "confirm", title, message });
      }
    });
    vm.setProp(uiObj, "confirm", uiConfirmFn);
    uiConfirmFn.dispose();

    const uiOpenWizardFn = vm.newFunction("openWizard", (wizardH, initialValuesH) => {
      const wizard = String(vm.dump(wizardH) ?? "");
      if (wizard.length === 0) {
        return;
      }
      const rawInit = initialValuesH ? (vm.dump(initialValuesH) as unknown) : undefined;
      const initialValues =
        typeof rawInit === "object" && rawInit !== null && !Array.isArray(rawInit)
          ? (rawInit as Record<string, unknown>)
          : undefined;
      pushUiEffect({
        type: "openWizard",
        wizard,
        ...(initialValues !== undefined ? { initialValues } : {}),
      });
    });
    vm.setProp(uiObj, "openWizard", uiOpenWizardFn);
    uiOpenWizardFn.dispose();

    const uiSetOptionsFn = vm.newFunction("setOptions", (fieldH, optionsH) => {
      const field = String(vm.dump(fieldH) ?? "").trim();
      const rawOptions = optionsH ? (vm.dump(optionsH) as unknown) : undefined;
      if (!field || !Array.isArray(rawOptions)) {
        return;
      }
      const options: Array<{ value: string; label: string }> = [];
      for (const item of rawOptions) {
        if (typeof item === "string") {
          options.push({ value: item, label: item });
        } else if (
          typeof item === "object" &&
          item !== null &&
          "value" in item &&
          typeof (item as { value?: unknown }).value === "string"
        ) {
          const typedItem = item as { value: string; label?: unknown };
          options.push({
            value: typedItem.value,
            label: typeof typedItem.label === "string" ? typedItem.label : typedItem.value,
          });
        }
      }
      mergeFieldOverride(field, { options });
    });
    vm.setProp(uiObj, "setOptions", uiSetOptionsFn);
    uiSetOptionsFn.dispose();

    const parseDomainValue = (rawFilter: unknown): FilterNode | null | undefined => {
      if (rawFilter === null) {
        return null;
      }
      if (typeof rawFilter === "object" && !Array.isArray(rawFilter)) {
        const parsed = FilterNodeSchema.safeParse(rawFilter);
        return parsed.success ? parsed.data : undefined;
      }
      return undefined;
    };

    const uiSetDomainFn = vm.newFunction("setDomain", (fieldH, filterH) => {
      const field = String(vm.dump(fieldH) ?? "").trim();
      const rawFilter = filterH ? (vm.dump(filterH) as unknown) : null;
      if (!field) {
        return;
      }
      const domain = parseDomainValue(rawFilter);
      if (domain !== undefined) {
        mergeFieldOverride(field, { domain });
      }
    });
    vm.setProp(uiObj, "setDomain", uiSetDomainFn);
    uiSetDomainFn.dispose();

    const uiSetFieldPropsFn = vm.newFunction("setFieldProps", (fieldH, propsH) => {
      const field = String(vm.dump(fieldH) ?? "").trim();
      const rawProps = propsH ? (vm.dump(propsH) as unknown) : undefined;
      if (!field || typeof rawProps !== "object" || rawProps === null || Array.isArray(rawProps)) {
        return;
      }
      const typed = rawProps as Record<string, unknown>;
      const patch: Partial<DynamicFieldOverride> = {};
      if (typeof typed.hidden === "boolean") patch.hidden = typed.hidden;
      if (typeof typed.readOnly === "boolean") patch.readOnly = typed.readOnly;
      if (typeof typed.required === "boolean") patch.required = typed.required;
      if (typeof typed.label === "string" && typed.label.trim().length > 0) {
        patch.label = typed.label.trim();
      }
      if ("value" in typed) {
        patch.value = typed.value;
      }
      mergeFieldOverride(field, patch);
    });
    vm.setProp(uiObj, "setFieldProps", uiSetFieldPropsFn);
    uiSetFieldPropsFn.dispose();

    const uiSetFieldFn = vm.newFunction("setField", (fieldH, valueH) => {
      const field = String(vm.dump(fieldH) ?? "").trim();
      const val = valueH ? (vm.dump(valueH) as unknown) : null;
      if (!field) {
        return;
      }
      mergeFieldOverride(field, { value: val });
    });
    vm.setProp(uiObj, "setField", uiSetFieldFn);
    uiSetFieldFn.dispose();

    const uiSetFieldOverrideFn = vm.newFunction("setFieldOverride", (fieldH, overrideH) => {
      const field = String(vm.dump(fieldH) ?? "").trim();
      const raw = overrideH ? (vm.dump(overrideH) as unknown) : undefined;
      if (!field || typeof raw !== "object" || raw === null || Array.isArray(raw)) {
        return;
      }
      const typed = raw as Record<string, unknown>;
      const patch: Partial<DynamicFieldOverride> = {};
      if (typeof typed.hidden === "boolean") patch.hidden = typed.hidden;
      if (typeof typed.readOnly === "boolean") patch.readOnly = typed.readOnly;
      if (typeof typed.required === "boolean") patch.required = typed.required;
      if (typeof typed.label === "string" && typed.label.trim().length > 0) {
        patch.label = typed.label.trim();
      }
      if ("domain" in typed) {
        const domain = parseDomainValue(typed.domain);
        if (domain !== undefined) {
          patch.domain = domain;
        }
      }
      if (Array.isArray(typed.options)) {
        const options = typed.options
          .filter(
            (item): item is { value: unknown; label: unknown } =>
              typeof item === "object" && item !== null,
          )
          .slice(0, 200)
          .map((item) => ({
            value: String(item.value ?? ""),
            label: String(item.label ?? item.value ?? ""),
          }));
        patch.options = options;
      }
      mergeFieldOverride(field, patch);
    });
    vm.setProp(uiObj, "setFieldOverride", uiSetFieldOverrideFn);
    uiSetFieldOverrideFn.dispose();

    const freezeUiRes = vm.evalCode(
      `
      (function(baseUi) {
        "use strict";
        var api = {
          toast: function(msg, variant) {
            baseUi.toast(msg, variant);
            return api;
          },
          notify: function(msg) {
            baseUi.toast(msg, "info");
            return api;
          },
          navigate: function(path) {
            baseUi.navigate(path);
            return api;
          },
          redirect: function(path) {
            baseUi.navigate(path);
            return api;
          },
          refresh: function() {
            baseUi.refresh();
            return api;
          },
          highlightField: function(field, message) {
            baseUi.highlightField(field, message);
            return api;
          },
          confirm: function(title, message) {
            baseUi.confirm(title, message);
            return api;
          },
          openWizard: function(wizard, initialValues) {
            baseUi.openWizard(wizard, initialValues);
            return api;
          },
          setOptions: function(field, options) {
            baseUi.setOptions(field, options);
            return api;
          },
          setDomain: function(field, filter) {
            baseUi.setDomain(field, filter);
            return api;
          },
          setFieldProps: function(field, props) {
            baseUi.setFieldProps(field, props);
            return api;
          },
          setFieldOverride: function(field, override) {
            baseUi.setFieldOverride(field, override);
            return api;
          },
          setField: function(field, value) {
            baseUi.setField(field, value);
            return api;
          },
          hide: function(field) {
            baseUi.setFieldProps(field, { hidden: true });
            return api;
          },
          show: function(field) {
            baseUi.setFieldProps(field, { hidden: false });
            return api;
          },
          readonly: function(field, flag) {
            baseUi.setFieldProps(field, { readOnly: flag === undefined ? true : Boolean(flag) });
            return api;
          },
          editable: function(field) {
            baseUi.setFieldProps(field, { readOnly: false });
            return api;
          },
          require: function(field, flag) {
            baseUi.setFieldProps(field, { required: flag === undefined ? true : Boolean(flag) });
            return api;
          },
          optional: function(field) {
            baseUi.setFieldProps(field, { required: false });
            return api;
          },
          label: function(field, text) {
            baseUi.setFieldProps(field, { label: String(text) });
            return api;
          },
          value: function(field, val) {
            baseUi.setField(field, val);
            return api;
          }
        };
        return Object.freeze(api);
      })
      `,
      "ui-chain.js",
    );
    let uiChainObj = uiObj;
    if (!freezeUiRes.error) {
      const frozenRes = vm.callFunction(freezeUiRes.value, vm.undefined, [uiObj]);
      freezeUiRes.value.dispose();
      if (!frozenRes.error) {
        uiChainObj = frozenRes.value;
      } else {
        frozenRes.error.dispose();
      }
    } else {
      freezeUiRes.error.dispose();
    }

    // 6. Build ctx inside QuickJS from JSON + deterministic now() + frozen runtime
    const ctxExpr = `(function() { var c = ${data.ctxJson}; c.now = function() { return ${JSON.stringify(data.nowIso)}; }; c.runtime = Object.freeze({ sdkVersion: ${JSON.stringify(effectiveSdkVersion)}, platformVersion: ${JSON.stringify(effectivePlatformVersion)} }); return c; })()`;
    const ctxRes = vm.evalCode(ctxExpr, "ctx.js");
    if (ctxRes.error) {
      const errDump = vm.dump(ctxRes.error);
      ctxRes.error.dispose();
      throw new Error(`Failed to initialize ctx: ${JSON.stringify(errDump)}`);
    }

    // 6. Harden & freeze prototypes and remove eval/Function
    const hardenRes = vm.evalCode(
      `
      (function() {
        "use strict";
        delete globalThis.eval;
        Object.freeze(Object.prototype);
        Object.freeze(Array.prototype);
        Object.freeze(Function.prototype);
        Object.freeze(String.prototype);
        Object.freeze(Number.prototype);
        Object.freeze(Boolean.prototype);
        Object.freeze(JSON);
        Object.freeze(Math);
        Object.freeze(Decimal);
        Object.freeze(Decimal.prototype);
      })();
      `,
      "harden.js",
    );
    if (hardenRes.error) {
      const errDump = vm.dump(hardenRes.error);
      hardenRes.error.dispose();
      throw new Error(`Failed to harden sandbox: ${JSON.stringify(errDump)}`);
    }
    hardenRes.value.dispose();

    const seqBuilderRes = vm.evalCode(
      `
      (function(dbObj) {
        "use strict";
        return Object.freeze({
          next: function(name) {
            return dbObj._seqNext(name);
          }
        });
      })
      `,
      "seq-sdk.js",
    );
    if (seqBuilderRes.error) {
      const errDump = vm.dump(seqBuilderRes.error);
      seqBuilderRes.error.dispose();
      throw new Error(`Failed to initialize seq SDK: ${JSON.stringify(errDump)}`);
    }
    const seqCallRes = vm.callFunction(seqBuilderRes.value, vm.undefined, [dbObj]);
    seqBuilderRes.value.dispose();
    if (seqCallRes.error) {
      const errDump = vm.dump(seqCallRes.error);
      seqCallRes.error.dispose();
      throw new Error(`Failed to construct seq SDK: ${JSON.stringify(errDump)}`);
    }
    const seqObj = seqCallRes.value;

    let isDryRun = false;
    let triggerName = "";
    try {
      const parsedCtx = JSON.parse(data.ctxJson) as { dryRun?: unknown; trigger?: unknown };
      isDryRun = parsedCtx.dryRun === true;
      triggerName = typeof parsedCtx.trigger === "string" ? parsedCtx.trigger : "";
    } catch {
      isDryRun = false;
    }

    const jobsBuilderRes = vm.evalCode(
      `
      (function(dbObj, isDryRun) {
        "use strict";
        return Object.freeze({
          enqueue: function(scriptName, payload, options) {
            if (isDryRun) {
              var e = new Error("${HOST_ERR_PREFIX}" + JSON.stringify({
                code: "SCRIPT_READ_ONLY",
                message: "jobs.enqueue is not allowed in dry-run mode",
                statusCode: 403
              }));
              e.code = "SCRIPT_READ_ONLY";
              e.statusCode = 403;
              throw e;
            }
            return dbObj._jobsEnqueue(scriptName, payload, options);
          }
        });
      })
      `,
      "jobs-sdk.js",
    );
    if (jobsBuilderRes.error) {
      const errDump = vm.dump(jobsBuilderRes.error);
      jobsBuilderRes.error.dispose();
      throw new Error(`Failed to initialize jobs SDK: ${JSON.stringify(errDump)}`);
    }
    const jobsCallRes = vm.callFunction(jobsBuilderRes.value, vm.undefined, [
      dbObj,
      isDryRun ? vm.true : vm.false,
    ]);
    jobsBuilderRes.value.dispose();
    if (jobsCallRes.error) {
      const errDump = vm.dump(jobsCallRes.error);
      jobsCallRes.error.dispose();
      throw new Error(`Failed to construct jobs SDK: ${JSON.stringify(errDump)}`);
    }
    const jobsObj = jobsCallRes.value;

    const notifyBuilderRes = vm.evalCode(
      `
      (function(dbObj, isDryRun) {
        "use strict";
        function throwReadOnly(fnName) {
          var e = new Error("${HOST_ERR_PREFIX}" + JSON.stringify({
            code: "SCRIPT_READ_ONLY",
            message: fnName + " is not allowed in dry-run mode",
            statusCode: 403
          }));
          e.code = "SCRIPT_READ_ONLY";
          e.statusCode = 403;
          throw e;
        }
        return Object.freeze({
          send: function(input) {
            if (isDryRun) {
              throwReadOnly("notify.send");
            }
            return dbObj._notifySend(input);
          },
          email: function(input) {
            if (isDryRun) {
              throwReadOnly("notify.email");
            }
            return dbObj._notifyEmail(input);
          },
          sendTemplate: function(input) {
            if (isDryRun) {
              throwReadOnly("notify.sendTemplate");
            }
            return dbObj._notifySendTemplate(input);
          },
          user: function(userId, title, body, linkPath) {
            if (isDryRun) {
              throwReadOnly("notify.user");
            }
            var payload = { userId: userId, title: title, body: body };
            if (linkPath !== undefined && linkPath !== null) {
              payload.linkPath = linkPath;
            }
            return dbObj._notifySend(payload);
          }
        });
      })
      `,
      "notify-sdk.js",
    );
    if (notifyBuilderRes.error) {
      const errDump = vm.dump(notifyBuilderRes.error);
      notifyBuilderRes.error.dispose();
      throw new Error(`Failed to initialize notify SDK: ${JSON.stringify(errDump)}`);
    }
    const notifyCallRes = vm.callFunction(notifyBuilderRes.value, vm.undefined, [
      dbObj,
      isDryRun ? vm.true : vm.false,
    ]);
    notifyBuilderRes.value.dispose();
    if (notifyCallRes.error) {
      const errDump = vm.dump(notifyCallRes.error);
      notifyCallRes.error.dispose();
      throw new Error(`Failed to construct notify SDK: ${JSON.stringify(errDump)}`);
    }
    const notifyObj = notifyCallRes.value;

    // 5c. Build frozen date SDK inside QuickJS backed by @erp/shared pure UTC calendar math
    const dateObj = vm.newObject();
    const dateTodayFn = vm.newFunction("today", () => vm.newString(calendarTodayUtc(data.nowIso)));
    vm.setProp(dateObj, "today", dateTodayFn);
    dateTodayFn.dispose();

    const dateAddDaysFn = vm.newFunction("addDays", (dateH, daysH) => {
      const dateStr = String(vm.dump(dateH) ?? "");
      const days = Number(vm.dump(daysH));
      return vm.newString(calendarAddDays(dateStr, days));
    });
    vm.setProp(dateObj, "addDays", dateAddDaysFn);
    dateAddDaysFn.dispose();

    const dateAddMonthsFn = vm.newFunction("addMonths", (dateH, monthsH) => {
      const dateStr = String(vm.dump(dateH) ?? "");
      const months = Number(vm.dump(monthsH));
      return vm.newString(calendarAddMonths(dateStr, months));
    });
    vm.setProp(dateObj, "addMonths", dateAddMonthsFn);
    dateAddMonthsFn.dispose();

    const dateDiffDaysFn = vm.newFunction("diffDays", (aH, bH) => {
      const a = String(vm.dump(aH) ?? "");
      const b = String(vm.dump(bH) ?? "");
      return vm.newNumber(calendarDiffDays(a, b));
    });
    vm.setProp(dateObj, "diffDays", dateDiffDaysFn);
    dateDiffDaysFn.dispose();

    const freezeDateRes = vm.evalCode(
      "(function(o) { return Object.freeze(o); })",
      "freeze-date.js",
    );
    if (!freezeDateRes.error) {
      const frozenRes = vm.callFunction(freezeDateRes.value, vm.undefined, [dateObj]);
      freezeDateRes.value.dispose();
      if (!frozenRes.error) frozenRes.value.dispose();
      else frozenRes.error.dispose();
    } else {
      freezeDateRes.error.dispose();
    }

    // 5d. Build frozen secrets & http SDKs (allowed ONLY in action, scheduled, after_* when !dryRun)
    const isPrivilegedTrigger =
      triggerName === "action" ||
      triggerName === "scheduled" ||
      triggerName === "after_create" ||
      triggerName === "after_update" ||
      triggerName === "after_delete";
    const allowSecretsAndHttp = isPrivilegedTrigger && !isDryRun;

    const privSdkBuilderRes = vm.evalCode(
      `
      (function(dbObj, allowed, isDryRun, triggerName) {
        "use strict";
        function throwForbidden(fnName) {
          var code = isDryRun ? "SCRIPT_READ_ONLY" : "SCRIPT_FORBIDDEN_CONSTRUCT";
          var reason = isDryRun
            ? fnName + " is not allowed in dry-run mode"
            : fnName + " is not allowed in '" + triggerName + "' scripts (allowed only in action, scheduled, and after_* hooks)";
          var e = new Error("${HOST_ERR_PREFIX}" + JSON.stringify({
            code: code,
            message: reason,
            statusCode: 403
          }));
          e.code = code;
          e.statusCode = 403;
          throw e;
        }
        return {
          secrets: Object.freeze({
            get: function(name) {
              if (!allowed) throwForbidden("secrets.get");
              return dbObj._secretsGet(name);
            }
          }),
          http: Object.freeze({
            fetch: function(url, options) {
              if (!allowed) throwForbidden("http.fetch");
              return dbObj._httpFetch(url, options);
            }
          }),
          settings: Object.freeze({
            get: function(key, modelSlug) {
              return dbObj._settingsGet(key, modelSlug);
            }
          }),
          currency: Object.freeze({
            base: function() {
              return dbObj._currencyBase();
            },
            rate: function(code, date) {
              return dbObj._currencyRate(code, date);
            },
            convert: function(amount, from, to, date) {
              return dbObj._currencyConvert(amount, from, to, date);
            }
          }),
          ledger: Object.freeze({
            reverse: function(args) {
              if (isDryRun) {
                throw new Error("DRY_RUN_BLOCKED: ledger.reverse() is blocked in dry-run mode");
              }
              return dbObj._ledgerReverse(args);
            }
          }),
          doc: Object.freeze({
            convert: function(args) {
              if (isDryRun) {
                throw new Error("DRY_RUN_BLOCKED: doc.convert() is blocked in dry-run mode");
              }
              return dbObj._docConvert(args);
            }
          }),
          portal: Object.freeze({
            createLink: function(args) {
              if (isDryRun) {
                throw new Error("DRY_RUN_BLOCKED: portal.createLink() is blocked in dry-run mode");
              }
              return dbObj._portalCreateLink(args);
            }
          })
        };
      })
      `,
      "priv-sdk.js",
    );
    if (privSdkBuilderRes.error) {
      const errDump = vm.dump(privSdkBuilderRes.error);
      privSdkBuilderRes.error.dispose();
      throw new Error(`Failed to initialize secrets/http SDK: ${JSON.stringify(errDump)}`);
    }
    const triggerNameHandle = vm.newString(triggerName);
    const privSdkCallRes = vm.callFunction(privSdkBuilderRes.value, vm.undefined, [
      dbObj,
      allowSecretsAndHttp ? vm.true : vm.false,
      isDryRun ? vm.true : vm.false,
      triggerNameHandle,
    ]);
    triggerNameHandle.dispose();
    privSdkBuilderRes.value.dispose();
    if (privSdkCallRes.error) {
      const errDump = vm.dump(privSdkCallRes.error);
      privSdkCallRes.error.dispose();
      throw new Error(`Failed to construct secrets/http SDK: ${JSON.stringify(errDump)}`);
    }
    const secretsObj = vm.getProp(privSdkCallRes.value, "secrets");
    const httpObj = vm.getProp(privSdkCallRes.value, "http");
    const settingsObj = vm.getProp(privSdkCallRes.value, "settings");
    const currencyObj = vm.getProp(privSdkCallRes.value, "currency");
    const ledgerObj = vm.getProp(privSdkCallRes.value, "ledger");
    const docObj = vm.getProp(privSdkCallRes.value, "doc");
    const portalObj = vm.getProp(privSdkCallRes.value, "portal");
    privSdkCallRes.value.dispose();

    // 5e. Build frozen env Fluent ORM SDK v3 inside QuickJS
    const envBuilderRes = vm.evalCode(
      `
      (function(__hostCall) {
        "use strict";
        function callHost(method, args) {
          try {
            var raw = __hostCall(method, JSON.stringify(args));
            return JSON.parse(raw);
          } catch (err) {
            var msg = err && typeof err.message === "string" ? err.message : String(err);
            var prefix = "${HOST_ERR_PREFIX}";
            var idx = msg.indexOf(prefix);
            if (idx !== -1) {
              var jsonStr = msg.slice(idx + prefix.length);
              var e = new Error(prefix + jsonStr);
              try {
                var parsed = JSON.parse(jsonStr);
                if (parsed && typeof parsed.code === "string") e.code = parsed.code;
                if (parsed && typeof parsed.statusCode === "number") e.statusCode = parsed.statusCode;
                if (parsed && Array.isArray(parsed.details)) e.details = parsed.details;
              } catch (_) {}
              throw e;
            }
            throw err;
          }
        }

        var OP_MAP = {
          eq: "eq",
          neq: "ne",
          gt: "gt",
          gte: "gte",
          lt: "lt",
          lte: "lte",
          in: "in",
          notIn: "nin",
          contains: "contains",
          startsWith: "startswith",
          isNull: "isnull"
        };

        function normalizeScalar(v) {
          if (typeof Decimal !== "undefined" && v instanceof Decimal) {
            return v.toString();
          }
          return v;
        }

        function compileFilter(input) {
          if (input === undefined || input === null) {
            return null;
          }
          if (typeof input !== "object" || Array.isArray(input)) {
            throw new Error("ORM where() expects a filter object");
          }
          if (
            Object.prototype.hasOwnProperty.call(input, "and") ||
            Object.prototype.hasOwnProperty.call(input, "or") ||
            Object.prototype.hasOwnProperty.call(input, "not") ||
            (Object.prototype.hasOwnProperty.call(input, "field") &&
              Object.prototype.hasOwnProperty.call(input, "op"))
          ) {
            return input;
          }
          var clauses = [];
          var keys = Object.keys(input);
          for (var i = 0; i < keys.length; i += 1) {
            var field = keys[i];
            var val = input[field];
            if (val === undefined) {
              continue;
            }
            if (val === null) {
              clauses.push({ field: field, op: "isnull", value: true });
              continue;
            }
            if (
              typeof val === "object" &&
              !Array.isArray(val) &&
              !(typeof Decimal !== "undefined" && val instanceof Decimal)
            ) {
              var opKeys = Object.keys(val);
              if (opKeys.length === 0) {
                throw new Error("Empty operator object for field '" + field + "'");
              }
              for (var j = 0; j < opKeys.length; j += 1) {
                var opKey = opKeys[j];
                var opVal = val[opKey];
                if (!Object.prototype.hasOwnProperty.call(OP_MAP, opKey)) {
                  throw new Error("Unsupported ORM filter operator '" + opKey + "'");
                }
                if (opKey === "isNull") {
                  clauses.push({ field: field, op: "isnull", value: Boolean(opVal) });
                } else if (opKey === "eq" && opVal === null) {
                  clauses.push({ field: field, op: "isnull", value: true });
                } else if (opKey === "neq" && opVal === null) {
                  clauses.push({ field: field, op: "isnull", value: false });
                } else if (Array.isArray(opVal)) {
                  clauses.push({
                    field: field,
                    op: OP_MAP[opKey],
                    value: opVal.map(normalizeScalar)
                  });
                } else {
                  clauses.push({
                    field: field,
                    op: OP_MAP[opKey],
                    value: normalizeScalar(opVal)
                  });
                }
              }
              continue;
            }
            clauses.push({ field: field, op: "eq", value: normalizeScalar(val) });
          }
          if (clauses.length === 0) {
            return null;
          }
          return clauses.length === 1 ? clauses[0] : { and: clauses };
        }

        function cloneState(s) {
          return {
            andFilters: s.andFilters.slice(),
            orFilters: s.orFilters.slice(),
            includes: s.includes.slice(),
            sort: s.sort.slice(),
            limitVal: s.limitVal,
            offsetVal: s.offsetVal,
            selectedFields: s.selectedFields ? s.selectedFields.slice() : undefined
          };
        }

        function OrmQueryBuilder(app, model, state) {
          this._app = app;
          this._model = model;
          this._state = state || {
            andFilters: [],
            orFilters: [],
            includes: [],
            sort: [],
            limitVal: undefined,
            offsetVal: undefined,
            selectedFields: undefined
          };
        }

        OrmQueryBuilder.prototype._buildFilter = function() {
          var andNode = null;
          if (this._state.andFilters.length === 1) {
            andNode = this._state.andFilters[0];
          } else if (this._state.andFilters.length > 1) {
            andNode = { and: this._state.andFilters };
          }
          if (this._state.orFilters.length === 0) {
            return andNode;
          }
          var branches = andNode ? [andNode].concat(this._state.orFilters) : this._state.orFilters;
          return branches.length === 1 ? branches[0] : { or: branches };
        };

        OrmQueryBuilder.prototype.where = function(filter) {
          var next = cloneState(this._state);
          var compiled = compileFilter(filter);
          if (compiled) next.andFilters.push(compiled);
          return new OrmQueryBuilder(this._app, this._model, next);
        };

        OrmQueryBuilder.prototype.orWhere = function(filter) {
          var next = cloneState(this._state);
          var compiled = compileFilter(filter);
          if (compiled) next.orFilters.push(compiled);
          return new OrmQueryBuilder(this._app, this._model, next);
        };

        OrmQueryBuilder.prototype.include = function() {
          var next = cloneState(this._state);
          for (var i = 0; i < arguments.length; i += 1) {
            var arg = arguments[i];
            if (Array.isArray(arg)) {
              for (var j = 0; j < arg.length; j += 1) {
                next.includes.push(arg[j]);
              }
            } else if (arg !== undefined && arg !== null) {
              next.includes.push(arg);
            }
          }
          return new OrmQueryBuilder(this._app, this._model, next);
        };

        OrmQueryBuilder.prototype.orderBy = function(field, dir) {
          var next = cloneState(this._state);
          var d = dir === "desc" ? "desc" : "asc";
          next.sort.push(d === "desc" ? "-" + field : field);
          return new OrmQueryBuilder(this._app, this._model, next);
        };

        OrmQueryBuilder.prototype.limit = function(n) {
          var next = cloneState(this._state);
          next.limitVal = n;
          return new OrmQueryBuilder(this._app, this._model, next);
        };

        OrmQueryBuilder.prototype.offset = function(n) {
          var next = cloneState(this._state);
          next.offsetVal = n;
          return new OrmQueryBuilder(this._app, this._model, next);
        };

        OrmQueryBuilder.prototype.select = function() {
          var next = cloneState(this._state);
          var fields = [];
          for (var i = 0; i < arguments.length; i += 1) {
            var arg = arguments[i];
            if (Array.isArray(arg)) {
              for (var j = 0; j < arg.length; j += 1) fields.push(arg[j]);
            } else if (arg !== undefined && arg !== null) {
              fields.push(arg);
            }
          }
          next.selectedFields = fields;
          return new OrmQueryBuilder(this._app, this._model, next);
        };

        OrmQueryBuilder.prototype.all = function() {
          var opts = {};
          var filter = this._buildFilter();
          if (filter) opts.filter = filter;
          if (this._state.sort.length > 0) opts.sort = this._state.sort;
          if (this._state.limitVal !== undefined) opts.limit = this._state.limitVal;
          if (this._state.offsetVal !== undefined) opts.offset = this._state.offsetVal;
          if (this._state.selectedFields && this._state.selectedFields.length > 0) {
            opts.fields = this._state.selectedFields;
          }
          var args = { app: this._app, model: this._model, options: opts };
          if (this._state.includes.length > 0) {
            args.include = this._state.includes;
          }
          var res = callHost("db.query", args);
          return res && Array.isArray(res.data) ? res.data : [];
        };

        OrmQueryBuilder.prototype.first = function() {
          var rows = this.limit(1).all();
          return rows.length > 0 ? rows[0] : null;
        };

        OrmQueryBuilder.prototype.find = function(id) {
          var args = { app: this._app, model: this._model, id: id };
          if (this._state.includes.length > 0) {
            args.include = this._state.includes;
          }
          try {
            return callHost("db.get", args);
          } catch (err) {
            if (err && err.code === "RECORD_NOT_FOUND") {
              return null;
            }
            throw err;
          }
        };

        OrmQueryBuilder.prototype.findMany = function(ids) {
          var args = { app: this._app, model: this._model, ids: ids };
          if (this._state.includes.length > 0) {
            args.include = this._state.includes;
          }
          return callHost("db.getMany", args);
        };

        OrmQueryBuilder.prototype.count = function() {
          return callHost("db.count", {
            app: this._app,
            model: this._model,
            filter: this._buildFilter()
          });
        };

        OrmQueryBuilder.prototype.exists = function() {
          return this.limit(1).select("id").all().length > 0;
        };

        function runScalarAgg(builder, fn, field) {
          var opts = {
            metrics: [{ fn: fn, field: field, alias: "val" }]
          };
          var filter = builder._buildFilter();
          if (filter) opts.filter = filter;
          var res = callHost("db.aggregate", {
            app: builder._app,
            model: builder._model,
            options: opts
          });
          if (!res || !Array.isArray(res.rows) || res.rows.length === 0) {
            return null;
          }
          var val = res.rows[0].val;
          return val === undefined ? null : val;
        }

        OrmQueryBuilder.prototype.sum = function(field) {
          return runScalarAgg(this, "sum", field);
        };

        OrmQueryBuilder.prototype.avg = function(field) {
          return runScalarAgg(this, "avg", field);
        };

        OrmQueryBuilder.prototype.min = function(field) {
          return runScalarAgg(this, "min", field);
        };

        OrmQueryBuilder.prototype.max = function(field) {
          return runScalarAgg(this, "max", field);
        };

        OrmQueryBuilder.prototype.updateWhere = function(patch) {
          var MAX_BULK = 100;
          var hasExplicitLimit = typeof this._state.limitVal === "number";
          var effectiveLimit = hasExplicitLimit ? this._state.limitVal : MAX_BULK;
          if (effectiveLimit > MAX_BULK) {
            var errOver = new Error("updateWhere() exceeds maximum batch limit of " + MAX_BULK + " records");
            errOver.code = "BULK_LIMIT_EXCEEDED";
            throw errOver;
          }
          var probeBuilder = this.limit(effectiveLimit + 1).select("id");
          var rows = probeBuilder.all();
          if (rows.length > MAX_BULK) {
            var errExceeded = new Error("updateWhere() matched more than " + MAX_BULK + " records; refine your filter or pass .limit(n <= " + MAX_BULK + ")");
            errExceeded.code = "BULK_LIMIT_EXCEEDED";
            throw errExceeded;
          }
          if (rows.length > effectiveLimit) {
            rows = rows.slice(0, effectiveLimit);
          }
          if (rows.length === 0) {
            return [];
          }
          var updates = [];
          for (var i = 0; i < rows.length; i += 1) {
            updates.push({ id: rows[i].id, data: patch });
          }
          return callHost("db.bulkUpdate", {
            app: this._app,
            model: this._model,
            updates: updates
          });
        };

        function createModelHandle(app, model) {
          var handle = new OrmQueryBuilder(app, model);
          handle._app = app;
          handle._model = model;
          handle.create = function(data) {
            return callHost("db.create", { app: app, model: model, data: data });
          };
          handle.update = function(id, data) {
            return callHost("db.update", { app: app, model: model, id: id, data: data });
          };
          handle.delete = function(id) {
            return callHost("db.delete", { app: app, model: model, id: id });
          };
          handle.upsert = function(match, data) {
            return callHost("orm.upsert", { app: app, model: model, match: match, data: data });
          };
          handle.logNote = function(id, body) {
            return callHost("orm.logNote", { app: app, model: model, id: id, body: body });
          };
          handle.scheduleActivity = function(id, input) {
            return callHost("orm.scheduleActivity", { app: app, model: model, id: id, input: input });
          };
          handle.transition = function(id, transitionName) {
            return callHost("orm.transition", { app: app, model: model, id: id, transitionName: transitionName });
          };
          return Object.freeze(handle);
        }

        function createAppProxy(appName) {
          return new Proxy({}, {
            get: function(_target, prop) {
              if (typeof prop !== "string" || prop === "then") return undefined;
              return createModelHandle(appName, prop);
            }
          });
        }

        var currentProxy = createAppProxy("__current__");
        return new Proxy({
          current: currentProxy,
          model: function(modelApiName) {
            return createModelHandle("__current__", modelApiName);
          }
        }, {
          get: function(target, prop) {
            if (typeof prop !== "string" || prop === "then") return undefined;
            if (Object.prototype.hasOwnProperty.call(target, prop)) {
              return target[prop];
            }
            return createAppProxy(prop);
          }
        });
      })
      `,
      "env-sdk.js",
    );
    if (envBuilderRes.error) {
      const errDump = vm.dump(envBuilderRes.error);
      envBuilderRes.error.dispose();
      throw new Error(`Failed to initialize env SDK: ${JSON.stringify(errDump)}`);
    }
    const envCallRes = vm.callFunction(envBuilderRes.value, vm.undefined, [hostCallFn]);
    envBuilderRes.value.dispose();
    if (envCallRes.error) {
      const errDump = vm.dump(envCallRes.error);
      envCallRes.error.dispose();
      throw new Error(`Failed to construct env SDK: ${JSON.stringify(errDump)}`);
    }
    const envObj = envCallRes.value;

    // 5f. Build LunarScript v4 globals: rel, lines, relOf, chatter, workflow, pdf, excel, calc
    const isReadOnlyTrigger =
      triggerName === "on_load" ||
      triggerName === "field_change" ||
      triggerName === "before_create" ||
      triggerName === "before_update" ||
      triggerName === "before_delete";
    const blockSideEffects = isDryRun || isReadOnlyTrigger;

    const lunarBuilderRes = vm.evalCode(
      `
      (function(__hostCall, ctxObj, blockSideEffects, isDryRun, triggerName) {
        "use strict";
        function callHost(method, args) {
          try {
            var raw = __hostCall(method, JSON.stringify(args));
            return JSON.parse(raw);
          } catch (err) {
            var msg = err && typeof err.message === "string" ? err.message : String(err);
            var prefix = "${HOST_ERR_PREFIX}";
            var idx = msg.indexOf(prefix);
            if (idx !== -1) {
              var jsonStr = msg.slice(idx + prefix.length);
              var e = new Error(prefix + jsonStr);
              try {
                var parsed = JSON.parse(jsonStr);
                if (parsed && typeof parsed.code === "string") e.code = parsed.code;
                if (parsed && typeof parsed.statusCode === "number") e.statusCode = parsed.statusCode;
                if (parsed && Array.isArray(parsed.details)) e.details = parsed.details;
              } catch (_) {}
              throw e;
            }
            throw err;
          }
        }

        function throwReadOnly(fnName) {
          var reason = isDryRun
            ? fnName + " is not allowed in dry-run mode"
            : fnName + " is not allowed in read-only trigger '" + triggerName + "'";
          var e = new Error("${HOST_ERR_PREFIX}" + JSON.stringify({
            code: "SCRIPT_READ_ONLY",
            message: reason,
            statusCode: 403
          }));
          e.code = "SCRIPT_READ_ONLY";
          e.statusCode = 403;
          throw e;
        }

        function parseModelRef(modelRef) {
          if (typeof modelRef === "string") {
            var trimmed = modelRef.trim();
            var dotIdx = trimmed.indexOf(".");
            if (dotIdx > 0 && dotIdx < trimmed.length - 1) {
              return { app: trimmed.slice(0, dotIdx), model: trimmed.slice(dotIdx + 1) };
            }
            return { app: ctxObj.app || "__current__", model: trimmed };
          }
          if (modelRef && typeof modelRef === "object") {
            var m = modelRef._model || modelRef.model;
            var a = modelRef._app || modelRef.app || ctxObj.app || "__current__";
            if (typeof m === "string" && m.length > 0) {
              return { app: a, model: m };
            }
          }
          throw new Error("Invalid model reference; expected 'model', 'app.model', or env.<app>.<model>");
        }

        function currentRecordId() {
          if (ctxObj && ctxObj.record && typeof ctxObj.record.id === "string" && ctxObj.record.id.length > 0) {
            return ctxObj.record.id;
          }
          return null;
        }

        var relFn = function(fieldApiName) {
          var payload = {
            app: ctxObj.app || "__current__",
            model: ctxObj.model,
            field: fieldApiName
          };
          if (ctxObj && ctxObj.record && typeof ctxObj.record === "object") {
            payload.record = ctxObj.record;
          }
          var id = currentRecordId();
          if (id) {
            payload.id = id;
          }
          return callHost("rel.resolve", payload);
        };

        var linesFn = function(fieldApiName, opts) {
          var o = opts && typeof opts === "object" ? opts : {};
          var payload = {
            app: ctxObj.app || "__current__",
            model: ctxObj.model,
            id: o.id || currentRecordId(),
            field: fieldApiName
          };
          if (o.limit !== undefined) payload.limit = o.limit;
          if (o.filter !== undefined) payload.filter = o.filter;
          if (o.sort !== undefined) payload.sort = o.sort;
          if (o.fields !== undefined) payload.fields = o.fields;
          return callHost("rel.lines", payload);
        };

        var relOfFn = function(modelRef, record, fieldApiName) {
          var ref = parseModelRef(modelRef);
          var payload = {
            app: ref.app,
            model: ref.model,
            field: fieldApiName
          };
          if (record && typeof record === "object") {
            payload.record = record;
            if (typeof record.id === "string" && record.id.length > 0) {
              payload.id = record.id;
            }
          } else if (typeof record === "string" && record.length > 0) {
            payload.id = record;
          }
          return callHost("rel.resolve", payload);
        };

        var chatterApi = Object.freeze({
          note: function(body, opts) {
            if (blockSideEffects) throwReadOnly("chatter.note");
            var o = opts && typeof opts === "object" ? opts : {};
            return callHost("orm.logNote", {
              app: o.app || ctxObj.app || "__current__",
              model: o.model || ctxObj.model,
              id: o.id || currentRecordId(),
              body: body
            });
          },
          log: function(modelRef, id, body, opts) {
            if (blockSideEffects) throwReadOnly("chatter.log");
            var ref = parseModelRef(modelRef);
            var payload = {
              app: ref.app,
              model: ref.model,
              id: id,
              body: body
            };
            if (opts && typeof opts === "object") {
              payload.opts = opts;
            }
            return callHost("orm.logNote", payload);
          },
          activity: function(summary, opts) {
            if (blockSideEffects) throwReadOnly("chatter.activity");
            var o = opts && typeof opts === "object" ? opts : {};
            var input = {
              type: o.type || "todo",
              summary: summary
            };
            if (o.note !== undefined) input.note = o.note;
            if (o.dueDays !== undefined) input.dueDays = o.dueDays;
            if (o.dueDate !== undefined) input.dueDate = o.dueDate;
            if (o.assignedTo !== undefined) input.assignedTo = o.assignedTo;
            return callHost("orm.scheduleActivity", {
              app: o.app || ctxObj.app || "__current__",
              model: o.model || ctxObj.model,
              id: o.id || currentRecordId(),
              input: input
            });
          },
          schedule: function(modelRef, id, opts) {
            if (blockSideEffects) throwReadOnly("chatter.schedule");
            var ref = parseModelRef(modelRef);
            return callHost("orm.scheduleActivity", {
              app: ref.app,
              model: ref.model,
              id: id,
              input: opts || {}
            });
          }
        });

        var workflowApi = Object.freeze({
          go: function(transitionName) {
            if (blockSideEffects) throwReadOnly("workflow.go");
            return callHost("orm.transition", {
              app: ctxObj.app || "__current__",
              model: ctxObj.model,
              id: currentRecordId(),
              transitionName: transitionName
            });
          },
          transition: function(modelRef, id, transitionName) {
            if (blockSideEffects) throwReadOnly("workflow.transition");
            var ref = parseModelRef(modelRef);
            return callHost("orm.transition", {
              app: ref.app,
              model: ref.model,
              id: id,
              transitionName: transitionName
            });
          }
        });

        var pdfApi = Object.freeze({
          render: function(templateKey, opts) {
            if (blockSideEffects) throwReadOnly("pdf.render");
            var o = opts && typeof opts === "object" ? opts : {};
            var payload = {
              templateKey: templateKey,
              app: o.app || ctxObj.app || "__current__",
              model: o.model || ctxObj.model,
              recordId: o.recordId || currentRecordId()
            };
            if (o.fileName !== undefined) payload.fileName = o.fileName;
            if (o.lang !== undefined) payload.lang = o.lang;
            return callHost("pdf.render", payload);
          }
        });

        var excelApi = Object.freeze({
          export: function(modelRef, opts) {
            if (blockSideEffects) throwReadOnly("excel.export");
            var ref = parseModelRef(modelRef);
            var o = opts && typeof opts === "object" ? opts : {};
            var payload = {
              app: ref.app,
              model: ref.model
            };
            if (o.filter !== undefined) payload.filter = o.filter;
            if (o.sort !== undefined) payload.sort = o.sort;
            if (o.fields !== undefined) payload.fields = o.fields;
            if (o.limit !== undefined) payload.limit = o.limit;
            if (o.fileName !== undefined) payload.fileName = o.fileName;
            if (o.sheetName !== undefined) payload.sheetName = o.sheetName;
            if (o.attachToApp !== undefined) payload.attachToApp = o.attachToApp;
            if (o.attachToModel !== undefined) payload.attachToModel = o.attachToModel;
            if (o.attachToRecordId !== undefined) {
              payload.attachToRecordId = o.attachToRecordId;
            } else {
              var curId = currentRecordId();
              if (curId) payload.attachToRecordId = curId;
            }
            return callHost("excel.export", payload);
          }
        });

        function toDecimalValues(rows, field) {
          if (!Array.isArray(rows) || rows.length === 0) {
            return [];
          }
          var out = [];
          for (var i = 0; i < rows.length; i += 1) {
            var row = rows[i];
            var raw = field !== undefined && row && typeof row === "object" ? row[field] : row;
            if (raw === null || raw === undefined || raw === "") {
              continue;
            }
            out.push(Decimal.from(raw));
          }
          return out;
        }

        var calcApi = Object.freeze({
          sum: function(rows, field) {
            var vals = toDecimalValues(rows, field);
            var acc = Decimal.from("0");
            for (var i = 0; i < vals.length; i += 1) {
              acc = acc.add(vals[i]);
            }
            return acc.toString();
          },
          avg: function(rows, field) {
            var vals = toDecimalValues(rows, field);
            if (vals.length === 0) {
              return null;
            }
            var acc = Decimal.from("0");
            for (var i = 0; i < vals.length; i += 1) {
              acc = acc.add(vals[i]);
            }
            return acc.div(String(vals.length), 6, "HALF_UP").toString();
          },
          min: function(rows, field) {
            var vals = toDecimalValues(rows, field);
            if (vals.length === 0) {
              return null;
            }
            var best = vals[0];
            for (var i = 1; i < vals.length; i += 1) {
              if (vals[i].lt(best)) best = vals[i];
            }
            return best.toString();
          },
          max: function(rows, field) {
            var vals = toDecimalValues(rows, field);
            if (vals.length === 0) {
              return null;
            }
            var best = vals[0];
            for (var i = 1; i < vals.length; i += 1) {
              if (vals[i].gt(best)) best = vals[i];
            }
            return best.toString();
          },
          pct: function(amount, rate, scale) {
            var effScale = scale === undefined ? 2 : scale;
            return Decimal.from(amount).mul(Decimal.from(rate)).div("100", effScale, "HALF_UP").toString();
          },
          round: function(value, scale, mode) {
            var effScale = scale === undefined ? 2 : scale;
            var effMode = mode || "HALF_UP";
            return Decimal.from(value).round(effScale, effMode).toString();
          },
          money: function(value) {
            return Decimal.from(value).round(2, "HALF_UP").toString();
          }
        });

        return {
          rel: relFn,
          lines: linesFn,
          relOf: relOfFn,
          chatter: chatterApi,
          workflow: workflowApi,
          pdf: pdfApi,
          excel: excelApi,
          calc: calcApi
        };
      })
      `,
      "lunar-v4-sdk.js",
    );
    if (lunarBuilderRes.error) {
      const errDump = vm.dump(lunarBuilderRes.error);
      lunarBuilderRes.error.dispose();
      throw new Error(`Failed to initialize LunarScript v4 SDK: ${JSON.stringify(errDump)}`);
    }
    const triggerHandleV4 = vm.newString(triggerName);
    const lunarCallRes = vm.callFunction(lunarBuilderRes.value, vm.undefined, [
      hostCallFn,
      ctxRes.value,
      blockSideEffects ? vm.true : vm.false,
      isDryRun ? vm.true : vm.false,
      triggerHandleV4,
    ]);
    triggerHandleV4.dispose();
    lunarBuilderRes.value.dispose();
    if (lunarCallRes.error) {
      const errDump = vm.dump(lunarCallRes.error);
      lunarCallRes.error.dispose();
      throw new Error(`Failed to construct LunarScript v4 SDK: ${JSON.stringify(errDump)}`);
    }
    const relFnObj = vm.getProp(lunarCallRes.value, "rel");
    const linesFnObj = vm.getProp(lunarCallRes.value, "lines");
    const relOfFnObj = vm.getProp(lunarCallRes.value, "relOf");
    const chatterObj = vm.getProp(lunarCallRes.value, "chatter");
    const workflowObj = vm.getProp(lunarCallRes.value, "workflow");
    const pdfObj = vm.getProp(lunarCallRes.value, "pdf");
    const excelObj = vm.getProp(lunarCallRes.value, "excel");
    const calcObj = vm.getProp(lunarCallRes.value, "calc");
    lunarCallRes.value.dispose();

    // 7. Compile & invoke script wrapper function (__hostCall stays private in SDK closures)
    const wrapperCode = `(function(ctx, Decimal, log, abort, db, ui, seq, jobs, notify, date, secrets, http, settings, currency, ledger, doc, portal, env, rel, lines, relOf, chatter, workflow, pdf, excel, calc) { "use strict"; ${data.compiledJs}\n})`;
    const fnRes = vm.evalCode(wrapperCode, "script.js");
    if (fnRes.error) {
      const errDump = vm.dump(fnRes.error);
      fnRes.error.dispose();
      const durationMs = Date.now() - startedAt;
      emitResult({
        status: "error",
        result: null,
        logs,
        durationMs,
        errorCode: "SCRIPT_RUNTIME_ERROR",
        errorMessage:
          typeof errDump === "object" && errDump !== null && "message" in errDump
            ? String((errDump as { message?: unknown }).message)
            : String(errDump),
      });
      return;
    }

    const decGlobal = vm.getProp(vm.global, "Decimal");
    const callRes = vm.callFunction(fnRes.value, vm.undefined, [
      ctxRes.value,
      decGlobal,
      logObj,
      abortFn,
      dbObj,
      uiChainObj,
      seqObj,
      jobsObj,
      notifyObj,
      dateObj,
      secretsObj,
      httpObj,
      settingsObj,
      currencyObj,
      ledgerObj,
      docObj,
      portalObj,
      envObj,
      relFnObj,
      linesFnObj,
      relOfFnObj,
      chatterObj,
      workflowObj,
      pdfObj,
      excelObj,
      calcObj,
    ]);

    fnRes.value.dispose();
    decGlobal.dispose();
    ctxRes.value.dispose();
    logObj.dispose();
    abortFn.dispose();
    dbObj.dispose();
    if (uiChainObj !== uiObj) {
      uiChainObj.dispose();
    }
    uiObj.dispose();
    seqObj.dispose();
    jobsObj.dispose();
    notifyObj.dispose();
    dateObj.dispose();
    secretsObj.dispose();
    httpObj.dispose();
    settingsObj.dispose();
    currencyObj.dispose();
    ledgerObj.dispose();
    docObj.dispose();
    portalObj.dispose();
    envObj.dispose();
    relFnObj.dispose();
    linesFnObj.dispose();
    relOfFnObj.dispose();
    chatterObj.dispose();
    workflowObj.dispose();
    pdfObj.dispose();
    excelObj.dispose();
    calcObj.dispose();
    hostCallFn.dispose();

    const durationMs = Date.now() - startedAt;

    if (callRes.error) {
      const errDump = vm.dump(callRes.error) as unknown;
      callRes.error.dispose();
      const rawMsg =
        typeof errDump === "object" && errDump !== null && "message" in errDump
          ? String((errDump as { message?: unknown }).message)
          : String(errDump);

      const abortInfo = parseAbortPayload(rawMsg);
      if (abortInfo) {
        emitResult({
          status: "aborted",
          result: null,
          logs,
          durationMs,
          errorCode: abortInfo.code,
          errorMessage: abortInfo.message,
          ...(abortInfo.fieldErrors ? { fieldErrors: abortInfo.fieldErrors } : {}),
        });
        return;
      }

      const hostErrInfo = parseHostErrorPayload(rawMsg);
      if (hostErrInfo) {
        const mappedStatus: ScriptRunStatus =
          hostErrInfo.code === "SCRIPT_TIMEOUT"
            ? "timeout"
            : hostErrInfo.code === "SCRIPT_MEMORY_LIMIT"
              ? "memory_limit"
              : hostErrInfo.code === "SCRIPT_ABORTED"
                ? "aborted"
                : "error";
        emitResult({
          status: mappedStatus,
          result: null,
          logs,
          durationMs,
          errorCode: hostErrInfo.code,
          errorMessage: hostErrInfo.message,
          errorStatusCode: hostErrInfo.statusCode,
          ...(hostErrInfo.fieldErrors ? { fieldErrors: hostErrInfo.fieldErrors } : {}),
        });
        return;
      }

      if (/interrupted/i.test(rawMsg)) {
        emitResult({
          status: "timeout",
          result: null,
          logs,
          durationMs,
          errorCode: "SCRIPT_TIMEOUT",
          errorMessage: `Script execution exceeded ${data.timeoutMs}ms limit`,
        });
        return;
      }

      if (/out of memory/i.test(rawMsg)) {
        emitResult({
          status: "memory_limit",
          result: null,
          logs,
          durationMs,
          errorCode: "SCRIPT_MEMORY_LIMIT",
          errorMessage: "Script execution exceeded memory limit",
        });
        return;
      }

      emitResult({
        status: "error",
        result: null,
        logs,
        durationMs,
        errorCode: "SCRIPT_RUNTIME_ERROR",
        errorMessage: rawMsg,
      });
      return;
    }

    // JSON-only marshalling across the QuickJS boundary
    const jsonGlobal = vm.getProp(vm.global, "JSON");
    const stringifyFn = vm.getProp(jsonGlobal, "stringify");
    const jsonRes = vm.callFunction(stringifyFn, jsonGlobal, [callRes.value]);
    callRes.value.dispose();
    stringifyFn.dispose();
    jsonGlobal.dispose();

    let parsedResult: unknown = null;
    if (jsonRes.error) {
      jsonRes.error.dispose();
    } else {
      const jsonStr = vm.dump(jsonRes.value) as unknown;
      jsonRes.value.dispose();
      if (typeof jsonStr === "string") {
        parsedResult = JSON.parse(jsonStr) as unknown;
        if (
          isLegacySdk &&
          (triggerName === "before_create" || triggerName === "before_update") &&
          parsedResult !== null &&
          typeof parsedResult === "object" &&
          !Array.isArray(parsedResult) &&
          !Object.prototype.hasOwnProperty.call(parsedResult, "patch")
        ) {
          parsedResult = { patch: parsedResult };
          recordCompatNotice(
            "SHIM_PLAIN_HOOK_RETURN",
            "Returning a plain object from before_create/before_update is deprecated in SDK 2.0; return { patch } instead",
            "warning",
          );
        }
      }
    }

    emitResult({
      status: "ok",
      result: parsedResult,
      logs,
      durationMs,
      errorCode: null,
      errorMessage: null,
      uiEffects,
      ...(Object.keys(fieldOverrides).length > 0 ? { fieldOverrides } : {}),
      ...(compatNotices.length > 0 ? { compatNotices } : {}),
    });
  } finally {
    vm.dispose();
    runtime.dispose();
  }
}

const bootData = workerData as (SandboxWorkerData & SandboxWorkerBootData) | null | undefined;
const quickJSPromise = getQuickJS();

if (bootData && bootData.poolMode === true && parentPort) {
  const port = parentPort;
  port.on("message", (msg: unknown) => {
    if (typeof msg !== "object" || msg === null || (msg as { type?: unknown }).type !== "execute") {
      return;
    }
    const typed = msg as WorkerInboundMessage;
    const emitResult = (payload: SandboxWorkerResult): void => {
      port.postMessage({ type: "result", id: typed.id, payload });
    };
    const emitHostCall = (method: string, argsJson: string): void => {
      port.postMessage({ type: "host_call", id: typed.id, method, argsJson });
    };

    void quickJSPromise
      .then((QuickJS) => runInvocation(QuickJS, typed.data, emitResult, emitHostCall))
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        emitResult({
          status: "error",
          result: null,
          logs: [],
          durationMs: 0,
          errorCode: "SCRIPT_RUNTIME_ERROR",
          errorMessage: message,
        });
      });
  });

  void quickJSPromise.then(() => {
    port.postMessage({ type: "ready" });
  });
} else if (bootData && typeof bootData.compiledJs === "string") {
  const emitResult = (payload: SandboxWorkerResult): void => {
    parentPort?.postMessage({ type: "result", payload });
  };
  const emitHostCall = (method: string, argsJson: string): void => {
    parentPort?.postMessage({ type: "host_call", method, argsJson });
  };
  void quickJSPromise
    .then((QuickJS) => runInvocation(QuickJS, bootData, emitResult, emitHostCall))
    .catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      emitResult({
        status: "error",
        result: null,
        logs: [],
        durationMs: 0,
        errorCode: "SCRIPT_RUNTIME_ERROR",
        errorMessage: msg,
      });
    });
}
