import type { RuntimeCustomViewDto } from "@erp/shared";

export interface CustomViewContext {
  companyCode: string;
  companyId: string | null;
  appApiName: string;
  viewName: string;
  locale: string;
  dir: "ltr" | "rtl";
  theme: "light" | "dark";
  recordId?: string | null;
  record?: Record<string, unknown> | null;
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

  var Fragment = Symbol("sm.ui.Fragment");
  var rootState = null;
  var activeHooks = null;
  var hookIndex = 0;
  var pendingEffects = [];

  function isUnsafeUrl(value) {
    var trimmed = String(value || "").replace(/[\\u0000-\\u001f\\s]+/g, "").toLowerCase();
    return (
      trimmed.indexOf("javascript:") === 0 ||
      trimmed.indexOf("vbscript:") === 0 ||
      trimmed.indexOf("data:text/html") === 0
    );
  }

  function flattenChildren(children, out) {
    for (var i = 0; i < children.length; i++) {
      var child = children[i];
      if (child === null || child === undefined || typeof child === "boolean") continue;
      if (Array.isArray(child)) {
        flattenChildren(child, out);
      } else {
        out.push(child);
      }
    }
    return out;
  }

  function h(type, props) {
    var rawChildren = [];
    for (var i = 2; i < arguments.length; i++) {
      rawChildren.push(arguments[i]);
    }
    return {
      type: type,
      props: props && typeof props === "object" ? props : {},
      children: flattenChildren(rawChildren, [])
    };
  }

  function depsChanged(prev, next) {
    if (!prev || !next) return true;
    if (prev.length !== next.length) return true;
    for (var i = 0; i < next.length; i++) {
      if (!Object.is(prev[i], next[i])) return true;
    }
    return false;
  }

  function ensureHookSlot() {
    if (!activeHooks) {
      throw new Error("Hooks can only be called inside a component rendered by sm.ui.mount");
    }
    var idx = hookIndex++;
    if (idx >= activeHooks.length) {
      activeHooks.push({ value: undefined, deps: undefined, cleanup: undefined });
    }
    return activeHooks[idx];
  }

  function scheduleRender() {
    if (!rootState || rootState.scheduled) return;
    rootState.scheduled = true;
    Promise.resolve().then(function () {
      if (!rootState) return;
      rootState.scheduled = false;
      performRender();
    });
  }

  function useState(initial) {
    var slot = ensureHookSlot();
    if (!slot.initialized) {
      slot.value = typeof initial === "function" ? initial() : initial;
      slot.initialized = true;
    }
    var setState = function (next) {
      var resolved = typeof next === "function" ? next(slot.value) : next;
      if (!Object.is(slot.value, resolved)) {
        slot.value = resolved;
        scheduleRender();
      }
    };
    return [slot.value, setState];
  }

  function useRef(initial) {
    var slot = ensureHookSlot();
    if (!slot.initialized) {
      slot.value = { current: initial };
      slot.initialized = true;
    }
    return slot.value;
  }

  function useMemo(factory, deps) {
    var slot = ensureHookSlot();
    if (!slot.initialized || depsChanged(slot.deps, deps)) {
      slot.value = factory();
      slot.deps = deps;
      slot.initialized = true;
    }
    return slot.value;
  }

  function useEffect(effect, deps) {
    var slot = ensureHookSlot();
    var shouldRun = !slot.initialized || deps === undefined || depsChanged(slot.deps, deps);
    if (shouldRun) {
      slot.deps = deps;
      slot.initialized = true;
      pendingEffects.push({ slot: slot, effect: effect });
    }
  }

  function flushEffects() {
    var queue = pendingEffects;
    pendingEffects = [];
    for (var i = 0; i < queue.length; i++) {
      var item = queue[i];
      if (typeof item.slot.cleanup === "function") {
        try {
          item.slot.cleanup();
        } catch (_err) {
          // Ignore cleanup errors
        }
        item.slot.cleanup = undefined;
      }
      var res = item.effect();
      if (typeof res === "function") {
        item.slot.cleanup = res;
      }
    }
  }

  function buildDomNode(vnode) {
    if (vnode === null || vnode === undefined || typeof vnode === "boolean") {
      return document.createTextNode("");
    }
    if (typeof vnode === "string" || typeof vnode === "number") {
      return document.createTextNode(String(vnode));
    }
    if (Array.isArray(vnode)) {
      var arrFrag = document.createDocumentFragment();
      for (var a = 0; a < vnode.length; a++) {
        arrFrag.appendChild(buildDomNode(vnode[a]));
      }
      return arrFrag;
    }
    if (vnode.type === Fragment) {
      var frag = document.createDocumentFragment();
      for (var f = 0; f < vnode.children.length; f++) {
        frag.appendChild(buildDomNode(vnode.children[f]));
      }
      return frag;
    }
    if (typeof vnode.type === "function") {
      var compProps = Object.assign({}, vnode.props, { children: vnode.children });
      return buildDomNode(vnode.type(compProps));
    }

    var el = document.createElement(String(vnode.type));
    var props = vnode.props || {};
    var keys = Object.keys(props);
    for (var k = 0; k < keys.length; k++) {
      var key = keys[k];
      var lowerKey = key.toLowerCase();
      var val = props[key];
      if (
        key === "key" ||
        key === "children" ||
        lowerKey === "dangerouslysetinnerhtml" ||
        lowerKey === "srcdoc"
      )
        continue;
      if (key === "ref" && val && typeof val === "object") {
        val.current = el;
        continue;
      }
      if (lowerKey.indexOf("on") === 0 && lowerKey.length > 2) {
        if (typeof val === "function") {
          el.addEventListener(lowerKey.slice(2), val);
        }
        continue;
      }
      if (key === "className") {
        el.setAttribute("class", String(val == null ? "" : val));
        continue;
      }
      if (key === "htmlFor") {
        el.setAttribute("for", String(val == null ? "" : val));
        continue;
      }
      if (key === "style") {
        if (val && typeof val === "object") {
          var styleKeys = Object.keys(val);
          for (var s = 0; s < styleKeys.length; s++) {
            var sKey = styleKeys[s];
            el.style[sKey] = val[sKey];
          }
        } else if (typeof val === "string") {
          el.setAttribute("style", val);
        }
        continue;
      }
      if (key === "value" && "value" in el) {
        el.value = val == null ? "" : String(val);
        continue;
      }
      if (key === "checked" && "checked" in el) {
        el.checked = Boolean(val);
        continue;
      }
      if (
        (lowerKey === "href" ||
          lowerKey === "src" ||
          lowerKey === "xlink:href" ||
          lowerKey === "action" ||
          lowerKey === "formaction") &&
        isUnsafeUrl(val)
      ) {
        continue;
      }
      if (typeof val === "boolean") {
        if (val) el.setAttribute(key, "");
        continue;
      }
      if (val !== null && val !== undefined) {
        el.setAttribute(key, String(val));
      }
    }

    for (var c = 0; c < vnode.children.length; c++) {
      el.appendChild(buildDomNode(vnode.children[c]));
    }
    return el;
  }

  function render(vnode, container) {
    if (!container) return;
    var active = document.activeElement;
    var focusId = active && active.id ? active.id : null;
    var focusName = active && active.getAttribute ? active.getAttribute("name") : null;
    var selStart = null;
    var selEnd = null;
    if (active && typeof active.selectionStart === "number") {
      selStart = active.selectionStart;
      selEnd = active.selectionEnd;
    }

    var dom = buildDomNode(vnode);
    while (container.firstChild) {
      container.removeChild(container.firstChild);
    }
    container.appendChild(dom);

    if (focusId) {
      var restored = document.getElementById(focusId);
      if (restored && typeof restored.focus === "function") {
        restored.focus();
        if (selStart !== null && typeof restored.setSelectionRange === "function") {
          try {
            restored.setSelectionRange(selStart, selEnd == null ? selStart : selEnd);
          } catch (_err) {
            // Ignore non-text input types
          }
        }
      }
    } else if (focusName && container.querySelector) {
      var byName = container.querySelector('[name="' + String(focusName).replace(/"/g, '\\"') + '"]');
      if (byName && typeof byName.focus === "function") {
        byName.focus();
      }
    }
  }

  function performRender() {
    if (!rootState) return;
    activeHooks = rootState.hooks;
    hookIndex = 0;
    pendingEffects = [];
    var vnode;
    try {
      vnode = rootState.Component({});
    } finally {
      activeHooks = null;
    }
    render(vnode, rootState.container);
    flushEffects();
  }

  function mount(Component, selector) {
    var target =
      typeof selector === "string"
        ? document.querySelector(selector)
        : selector || document.querySelector("#app");
    if (!target) {
      target = document.querySelector("#app") || document.body;
    }
    rootState = {
      Component: Component,
      container: target,
      hooks: [],
      scheduled: false
    };
    performRender();
    return function unmount() {
      if (!rootState) return;
      for (var i = 0; i < rootState.hooks.length; i++) {
        var hook = rootState.hooks[i];
        if (hook && typeof hook.cleanup === "function") {
          try {
            hook.cleanup();
          } catch (_err) {
            // Ignore cleanup errors
          }
        }
      }
      rootState = null;
    };
  }

  function useRecords(model, params) {
    var stateTuple = useState({ data: [], total: 0, loading: true, error: null });
    var state = stateTuple[0];
    var setState = stateTuple[1];
    var tickTuple = useState(0);
    var tick = tickTuple[0];
    var setTick = tickTuple[1];
    var paramsKey = JSON.stringify(params || {});

    useEffect(function () {
      var cancelled = false;
      setState(function (prev) {
        return { data: prev.data, total: prev.total, loading: true, error: null };
      });
      call("data.list", Object.assign({ model: model }, params || {}))
        .then(function (res) {
          if (cancelled) return;
          var rows = res && Array.isArray(res.data) ? res.data : Array.isArray(res) ? res : [];
          var total = res && typeof res.total === "number" ? res.total : rows.length;
          setState({ data: rows, total: total, loading: false, error: null });
        })
        .catch(function (err) {
          if (cancelled) return;
          setState({ data: [], total: 0, loading: false, error: err && err.message ? err.message : String(err) });
        });
      return function () {
        cancelled = true;
      };
    }, [model, paramsKey, tick]);

    return {
      data: state.data,
      total: state.total,
      loading: state.loading,
      error: state.error,
      refetch: function () {
        setTick(function (n) { return n + 1; });
      }
    };
  }

  function useRecord(model, id) {
    var stateTuple = useState({ data: null, loading: Boolean(id), error: null });
    var state = stateTuple[0];
    var setState = stateTuple[1];
    var tickTuple = useState(0);
    var tick = tickTuple[0];
    var setTick = tickTuple[1];

    useEffect(function () {
      if (!id) {
        setState({ data: null, loading: false, error: null });
        return;
      }
      var cancelled = false;
      setState(function (prev) {
        return { data: prev.data, loading: true, error: null };
      });
      call("data.get", { model: model, id: id })
        .then(function (res) {
          if (cancelled) return;
          var rec = res && res.data ? res.data : res;
          setState({ data: rec, loading: false, error: null });
        })
        .catch(function (err) {
          if (cancelled) return;
          setState({ data: null, loading: false, error: err && err.message ? err.message : String(err) });
        });
      return function () {
        cancelled = true;
      };
    }, [model, id, tick]);

    return {
      data: state.data,
      loading: state.loading,
      error: state.error,
      refetch: function () {
        setTick(function (n) { return n + 1; });
      }
    };
  }

  function useAction(model, actionName) {
    var stateTuple = useState({ loading: false, error: null, result: null });
    var state = stateTuple[0];
    var setState = stateTuple[1];

    var run = function (options) {
      setState({ loading: true, error: null, result: null });
      return call("actions.run", Object.assign({ model: model, actionName: actionName }, options || {}))
        .then(function (res) {
          setState({ loading: false, error: null, result: res });
          return res;
        })
        .catch(function (err) {
          var msg = err && err.message ? err.message : String(err);
          setState({ loading: false, error: msg, result: null });
          throw err;
        });
    };

    return {
      run: run,
      loading: state.loading,
      error: state.error,
      result: state.result
    };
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
    workflow: {
      transition: function (model, id, transition, payload) {
        return call("workflow.transition", Object.assign({ model: model, id: id, transition: transition }, payload || {}));
      }
    },
    print: {
      render: function (templateIdOrName, recordId, opts) {
        return call("print.render", Object.assign({ template: templateIdOrName, recordId: recordId }, opts || {}));
      }
    },
    aggregate: {
      query: function (model, spec) {
        return call("aggregate.query", { model: model, spec: spec || {} });
      }
    },
    settings: {
      get: function (key) {
        return call("settings.get", key !== undefined ? { key: key } : {});
      }
    },
    auth: {
      me: function () {
        return call("auth.me", {});
      }
    },
    ui: {
      h: h,
      Fragment: Fragment,
      render: render,
      mount: mount,
      useState: useState,
      useEffect: useEffect,
      useMemo: useMemo,
      useRef: useRef,
      useRecords: useRecords,
      useRecord: useRecord,
      useAction: useAction,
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
