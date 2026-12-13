import { parentPort, workerData } from "node:worker_threads";
import {
  calendarAddDays,
  calendarAddMonths,
  calendarDiffDays,
  calendarTodayUtc,
  type DynamicFieldOverride,
  type FilterNode,
  FilterNodeSchema,
  type ScriptFieldError,
  type ScriptLogItem,
  type ScriptRunStatus,
  type UiEffect,
} from "@erp/shared";
import { getQuickJS } from "quickjs-emscripten";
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

async function run(): Promise<void> {
  const data = workerData as SandboxWorkerData;
  const startedAt = Date.now();
  let deadline = startedAt + data.timeoutMs;
  const logs: ScriptLogItem[] = [];
  const uiEffects: UiEffect[] = [];
  const MAX_UI_EFFECTS = 20;

  const QuickJS = await getQuickJS();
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

    // 3. Inject abort(code, message, fieldErrors?)
    const abortFn = vm.newFunction("abort", (codeH, msgH, fieldErrorsH) => {
      const code = String(vm.dump(codeH) ?? "SCRIPT_ABORTED");
      const message = String(vm.dump(msgH) ?? "Script aborted");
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

      parentPort.postMessage({ type: "host_call", method, argsJson });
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

    // 5. Build frozen synchronous db SDK inside QuickJS backed by __hostCall
    const dbBuilderRes = vm.evalCode(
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
        return Object.freeze({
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
          _secretsGet: function(name) {
            return callHost("secrets.get", { name: name });
          },
          _httpFetch: function(url, options) {
            return callHost("http.fetch", { url: url, options: options || {} });
          },
          _settingsGet: function(key, modelSlug) {
            return callHost("settings.get", { key: key, modelSlug: modelSlug });
          }
        });
      })
      `,
      "db-sdk.js",
    );
    if (dbBuilderRes.error) {
      const errDump = vm.dump(dbBuilderRes.error);
      dbBuilderRes.error.dispose();
      throw new Error(`Failed to initialize db SDK: ${JSON.stringify(errDump)}`);
    }
    const dbCallRes = vm.callFunction(dbBuilderRes.value, vm.undefined, [hostCallFn]);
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
      mergeFieldOverride(field, patch);
    });
    vm.setProp(uiObj, "setFieldProps", uiSetFieldPropsFn);
    uiSetFieldPropsFn.dispose();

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

    const freezeUiRes = vm.evalCode("(function(o) { return Object.freeze(o); })", "freeze-ui.js");
    if (!freezeUiRes.error) {
      const frozenRes = vm.callFunction(freezeUiRes.value, vm.undefined, [uiObj]);
      freezeUiRes.value.dispose();
      if (!frozenRes.error) {
        frozenRes.value.dispose();
      } else {
        frozenRes.error.dispose();
      }
    } else {
      freezeUiRes.error.dispose();
    }

    // 6. Build ctx inside QuickJS from JSON + deterministic now()
    const ctxExpr = `(function() { var c = ${data.ctxJson}; c.now = function() { return ${JSON.stringify(data.nowIso)}; }; return c; })()`;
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
    const privSdkCallRes = vm.callFunction(privSdkBuilderRes.value, vm.undefined, [
      dbObj,
      allowSecretsAndHttp ? vm.true : vm.false,
      isDryRun ? vm.true : vm.false,
      vm.newString(triggerName),
    ]);
    privSdkBuilderRes.value.dispose();
    if (privSdkCallRes.error) {
      const errDump = vm.dump(privSdkCallRes.error);
      privSdkCallRes.error.dispose();
      throw new Error(`Failed to construct secrets/http SDK: ${JSON.stringify(errDump)}`);
    }
    const secretsObj = vm.getProp(privSdkCallRes.value, "secrets");
    const httpObj = vm.getProp(privSdkCallRes.value, "http");
    const settingsObj = vm.getProp(privSdkCallRes.value, "settings");
    privSdkCallRes.value.dispose();

    // 7. Compile & invoke script wrapper function
    const wrapperCode = `(function(ctx, Decimal, log, abort, db, ui, seq, jobs, notify, date, secrets, http, settings, __hostCall) { "use strict"; ${data.compiledJs}\n})`;
    const fnRes = vm.evalCode(wrapperCode, "script.js");
    if (fnRes.error) {
      const errDump = vm.dump(fnRes.error);
      fnRes.error.dispose();
      const durationMs = Date.now() - startedAt;
      parentPort?.postMessage({
        type: "result",
        payload: {
          status: "error",
          result: null,
          logs,
          durationMs,
          errorCode: "SCRIPT_RUNTIME_ERROR",
          errorMessage:
            typeof errDump === "object" && errDump !== null && "message" in errDump
              ? String((errDump as { message?: unknown }).message)
              : String(errDump),
        } satisfies SandboxWorkerResult,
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
      uiObj,
      seqObj,
      jobsObj,
      notifyObj,
      dateObj,
      secretsObj,
      httpObj,
      settingsObj,
      hostCallFn,
    ]);

    fnRes.value.dispose();
    decGlobal.dispose();
    ctxRes.value.dispose();
    logObj.dispose();
    abortFn.dispose();
    dbObj.dispose();
    uiObj.dispose();
    seqObj.dispose();
    jobsObj.dispose();
    notifyObj.dispose();
    dateObj.dispose();
    secretsObj.dispose();
    httpObj.dispose();
    settingsObj.dispose();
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
        parentPort?.postMessage({
          type: "result",
          payload: {
            status: "aborted",
            result: null,
            logs,
            durationMs,
            errorCode: abortInfo.code,
            errorMessage: abortInfo.message,
            ...(abortInfo.fieldErrors ? { fieldErrors: abortInfo.fieldErrors } : {}),
          } satisfies SandboxWorkerResult,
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
        parentPort?.postMessage({
          type: "result",
          payload: {
            status: mappedStatus,
            result: null,
            logs,
            durationMs,
            errorCode: hostErrInfo.code,
            errorMessage: hostErrInfo.message,
            errorStatusCode: hostErrInfo.statusCode,
            ...(hostErrInfo.fieldErrors ? { fieldErrors: hostErrInfo.fieldErrors } : {}),
          } satisfies SandboxWorkerResult,
        });
        return;
      }

      if (/interrupted/i.test(rawMsg)) {
        parentPort?.postMessage({
          type: "result",
          payload: {
            status: "timeout",
            result: null,
            logs,
            durationMs,
            errorCode: "SCRIPT_TIMEOUT",
            errorMessage: `Script execution exceeded ${data.timeoutMs}ms limit`,
          } satisfies SandboxWorkerResult,
        });
        return;
      }

      if (/out of memory/i.test(rawMsg)) {
        parentPort?.postMessage({
          type: "result",
          payload: {
            status: "memory_limit",
            result: null,
            logs,
            durationMs,
            errorCode: "SCRIPT_MEMORY_LIMIT",
            errorMessage: "Script execution exceeded memory limit",
          } satisfies SandboxWorkerResult,
        });
        return;
      }

      parentPort?.postMessage({
        type: "result",
        payload: {
          status: "error",
          result: null,
          logs,
          durationMs,
          errorCode: "SCRIPT_RUNTIME_ERROR",
          errorMessage: rawMsg,
        } satisfies SandboxWorkerResult,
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
      }
    }

    parentPort?.postMessage({
      type: "result",
      payload: {
        status: "ok",
        result: parsedResult,
        logs,
        durationMs,
        errorCode: null,
        errorMessage: null,
        uiEffects,
        ...(Object.keys(fieldOverrides).length > 0 ? { fieldOverrides } : {}),
      } satisfies SandboxWorkerResult,
    });
  } finally {
    vm.dispose();
    runtime.dispose();
  }
}

void run().catch((err: unknown) => {
  const msg = err instanceof Error ? err.message : String(err);
  parentPort?.postMessage({
    type: "result",
    payload: {
      status: "error",
      result: null,
      logs: [],
      durationMs: 0,
      errorCode: "SCRIPT_RUNTIME_ERROR",
      errorMessage: msg,
    } satisfies SandboxWorkerResult,
  });
});
