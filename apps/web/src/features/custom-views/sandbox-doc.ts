import type { RuntimeCustomViewDto } from "@erp/shared";

export interface CustomViewContext {
  companyCode: string;
  companyId: string | null;
  appApiName: string;
  viewName: string;
  locale: string;
  dir: "ltr" | "rtl";
  theme: "light" | "dark";
}

export interface BuildCustomViewSrcDocInput {
  view: Pick<RuntimeCustomViewDto, "label" | "sourceHtml" | "sourceCss" | "compiledJs">;
  channelId: string;
  context: CustomViewContext;
  dir: "ltr" | "rtl";
  theme: "light" | "dark";
}

const SANDBOX_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob: https:;";

function escapeStyleContent(css: string): string {
  return css.replace(/<\/style/gi, "<\\/style");
}

function escapeScriptContent(js: string): string {
  return js.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
}

function safeJsonForScript(value: unknown): string {
  return escapeScriptContent(JSON.stringify(value));
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function buildThemeCss(theme: "light" | "dark"): string {
  if (theme === "dark") {
    return `:root {
  --sm-bg: #0f172a;
  --sm-fg: #f1f5f9;
  --sm-card: #1e293b;
  --sm-border: #334155;
  --sm-primary: #3b82f6;
  --sm-primary-fg: #ffffff;
  --sm-muted: #1e293b;
  --sm-muted-fg: #94a3b8;
  --sm-danger: #ef4444;
}`;
  }
  return `:root {
  --sm-bg: #f8fafc;
  --sm-fg: #0f172a;
  --sm-card: #ffffff;
  --sm-border: #e2e8f0;
  --sm-primary: #2563eb;
  --sm-primary-fg: #ffffff;
  --sm-muted: #f1f5f9;
  --sm-muted-fg: #64748b;
  --sm-danger: #dc2626;
}`;
}

/**
 * Builds the isolated HTML `srcDoc` for `<iframe sandbox="allow-scripts">`.
 * Includes strict CSP, theme variables, direction, safely escaped user code,
 * the `window.sm` postMessage RPC client, and global error reporting.
 */
export function buildCustomViewSrcDoc(input: BuildCustomViewSrcDocInput): string {
  const dir = input.dir === "rtl" ? "rtl" : "ltr";
  const theme = input.theme === "dark" ? "dark" : "light";
  const safeChannelId = safeJsonForScript(input.channelId);
  const safeContext = safeJsonForScript(input.context);
  const safeTitle = escapeHtmlAttr(input.view.label);
  const safeCss = escapeStyleContent(input.view.sourceCss);
  const safeJs = escapeScriptContent(input.view.compiledJs);
  const themeCss = buildThemeCss(theme);

  const rpcBootstrap = `(function () {
  var CHANNEL_ID = ${safeChannelId};
  var CONTEXT = ${safeContext};
  var seq = 0;
  var pending = new Map();

  function reportError(message, stack, source) {
    try {
      window.parent.postMessage({
        type: "sm:runtime:error",
        channelId: CHANNEL_ID,
        message: String(message || "Unknown runtime error"),
        stack: stack ? String(stack) : undefined,
        source: source ? String(source) : undefined
      }, "*");
    } catch (_err) {
      // Ignore postMessage failures when detached
    }
  }

  window.addEventListener("error", function (event) {
    var msg = event && event.message ? event.message : "Script error";
    var stack = event && event.error && event.error.stack ? event.error.stack : undefined;
    reportError(msg, stack, "error");
  });

  window.addEventListener("unhandledrejection", function (event) {
    var reason = event ? event.reason : "Unhandled promise rejection";
    var msg = reason && reason.message ? reason.message : String(reason);
    var stack = reason && reason.stack ? reason.stack : undefined;
    reportError(msg, stack, "unhandledrejection");
  });

  window.addEventListener("message", function (event) {
    var data = event.data;
    if (!data || typeof data !== "object") return;
    if (data.type !== "sm:rpc:response" || data.channelId !== CHANNEL_ID) return;
    var entry = pending.get(data.requestId);
    if (!entry) return;
    pending.delete(data.requestId);
    if (data.ok) {
      entry.resolve(data.result);
    } else {
      var errInfo = data.error || { code: "RPC_ERROR", message: "RPC request failed" };
      var err = new Error(errInfo.message || "RPC request failed");
      err.code = errInfo.code || "RPC_ERROR";
      entry.reject(err);
    }
  });

  function call(method, params) {
    var requestId = "req_" + (++seq) + "_" + Date.now();
    return new Promise(function (resolve, reject) {
      pending.set(requestId, { resolve: resolve, reject: reject });
      window.parent.postMessage({
        type: "sm:rpc:request",
        channelId: CHANNEL_ID,
        requestId: requestId,
        method: method,
        params: params || {}
      }, "*");
    });
  }

  window.sm = {
    context: CONTEXT,
    data: {
      list: function (model, options) {
        return call("data.list", Object.assign({ model: model }, options || {}));
      },
      get: function (model, id, options) {
        return call("data.get", Object.assign({ model: model, id: id }, options || {}));
      },
      create: function (model, payload) {
        return call("data.create", { model: model, payload: payload || {} });
      },
      update: function (model, id, payload, options) {
        return call("data.update", Object.assign({ model: model, id: id, payload: payload || {} }, options || {}));
      },
      delete: function (model, id) {
        return call("data.delete", { model: model, id: id });
      }
    },
    actions: {
      run: function (model, actionName, options) {
        return call("actions.run", Object.assign({ model: model, actionName: actionName }, options || {}));
      }
    },
    ui: {
      toast: function (message, variant) {
        return call("ui.toast", { message: String(message || ""), variant: variant || "info" });
      },
      navigate: function (to) {
        return call("ui.navigate", { to: String(to || "") });
      }
    }
  };
})();`;

  return `<!DOCTYPE html>
<html lang="${escapeHtmlAttr(input.context.locale)}" dir="${dir}" data-theme="${theme}">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="${SANDBOX_CSP}" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${safeTitle}</title>
<style>
${themeCss}
*, *::before, *::after { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: var(--sm-bg);
  color: var(--sm-fg);
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
</style>
<style>
${safeCss}
</style>
</head>
<body>
${input.view.sourceHtml}
<script>${rpcBootstrap}</script>
<script>
try {
${safeJs}
} catch (err) {
  window.dispatchEvent(new ErrorEvent("error", {
    message: err && err.message ? err.message : String(err),
    error: err
  }));
}
</script>
</body>
</html>`;
}
