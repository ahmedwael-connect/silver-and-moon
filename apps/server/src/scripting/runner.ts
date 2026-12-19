import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import type { SdkVersion } from "@erp/shared";
import type { SandboxWorkerData, SandboxWorkerResult } from "./worker.js";

export const DEFAULT_SCRIPT_TIMEOUT_MS = 500;
export const DEFAULT_SCRIPT_MEMORY_LIMIT_BYTES = 16 * 1024 * 1024;
export const DEFAULT_SCRIPT_MAX_STACK_BYTES = 256 * 1024;
const HOST_BRIDGE_BUFFER_BYTES = 1024 * 1024;
const HOST_ERR_PREFIX = "__HOST_ERR__:";

export type HostBridgeHandler = (args: unknown) => Promise<unknown>;

export interface RunSandboxedScriptOptions {
  compiledJs: string;
  ctx: Record<string, unknown>;
  nowIso?: string;
  timeoutMs?: number;
  memoryLimitBytes?: number;
  maxStackSizeBytes?: number;
  hostHandlers?: Record<string, HostBridgeHandler>;
  sdkVersion?: SdkVersion;
  platformVersion?: string;
}

function resolveWorkerSpec(): { url: URL; execArgv: string[] } {
  if (import.meta.url.endsWith(".ts")) {
    const siblingTs = new URL("./worker.ts", import.meta.url);
    return { url: siblingTs, execArgv: ["--import", "tsx"] };
  }

  const prodArgs = process.execArgv.includes("--conditions=production")
    ? ["--conditions=production"]
    : [];

  const siblingJs = new URL("./worker.js", import.meta.url);
  if (fs.existsSync(fileURLToPath(siblingJs))) {
    return { url: siblingJs, execArgv: prodArgs };
  }

  const builtJs = new URL("../../dist/scripting/worker.js", import.meta.url);
  if (fs.existsSync(fileURLToPath(builtJs))) {
    return { url: builtJs, execArgv: prodArgs };
  }

  const siblingTs = new URL("./worker.ts", import.meta.url);
  return { url: siblingTs, execArgv: ["--import", "tsx"] };
}

export async function runSandboxedScript(
  options: RunSandboxedScriptOptions,
): Promise<SandboxWorkerResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_SCRIPT_TIMEOUT_MS;
  const memoryLimitBytes = options.memoryLimitBytes ?? DEFAULT_SCRIPT_MEMORY_LIMIT_BYTES;
  const maxStackSizeBytes = options.maxStackSizeBytes ?? DEFAULT_SCRIPT_MAX_STACK_BYTES;
  const nowIso = options.nowIso ?? new Date().toISOString();
  const ctxJson = JSON.stringify(options.ctx);
  const sab = options.hostHandlers ? new SharedArrayBuffer(HOST_BRIDGE_BUFFER_BYTES) : null;

  const { url, execArgv } = resolveWorkerSpec();
  const workerData: SandboxWorkerData = {
    compiledJs: options.compiledJs,
    ctxJson,
    nowIso,
    timeoutMs,
    memoryLimitBytes,
    maxStackSizeBytes,
    sab,
    ...(options.sdkVersion !== undefined ? { sdkVersion: options.sdkVersion } : {}),
    ...(options.platformVersion !== undefined ? { platformVersion: options.platformVersion } : {}),
  };

  return new Promise<SandboxWorkerResult>((resolve) => {
    let settled = false;
    const startedAt = Date.now();
    const worker = new Worker(url, { workerData, execArgv });

    let hardTimer: NodeJS.Timeout | null = null;

    const finish = (res: SandboxWorkerResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (hardTimer) {
        clearTimeout(hardTimer);
        hardTimer = null;
      }
      void worker.terminate();
      resolve(res);
    };

    // Allow extra wall-clock headroom for cold `--import tsx` + QuickJS WASM
    // worker boot under concurrent CI CPU load without relaxing QuickJS CPU limits.
    const startupBufferMs = execArgv.includes("tsx") ? 4500 : 1500;
    const hardTimeoutMs = timeoutMs + startupBufferMs;

    const armHardTimer = (): void => {
      if (hardTimer) {
        clearTimeout(hardTimer);
      }
      hardTimer = setTimeout(() => {
        finish({
          status: "timeout",
          result: null,
          logs: [],
          durationMs: Date.now() - startedAt,
          errorCode: "SCRIPT_TIMEOUT",
          errorMessage: `Script worker exceeded hard timeout (${hardTimeoutMs}ms)`,
        });
      }, hardTimeoutMs);
    };

    const pauseHardTimer = (): void => {
      if (hardTimer) {
        clearTimeout(hardTimer);
        hardTimer = null;
      }
    };

    armHardTimer();

    worker.on("message", (msg: unknown) => {
      if (typeof msg !== "object" || msg === null || !("type" in msg)) {
        return;
      }
      const typed = msg as {
        type: string;
        payload?: SandboxWorkerResult;
        method?: string;
        argsJson?: string;
      };

      if (typed.type === "result" && typed.payload) {
        finish(typed.payload);
        return;
      }

      if (typed.type === "host_call" && sab && options.hostHandlers) {
        const method = typed.method ?? "";
        const handler = options.hostHandlers[method];
        const ctrl = new Int32Array(sab, 0, 2);
        const dataBytes = new Uint8Array(sab, 8);

        const writeResponse = (status: 1 | 2, text: string): void => {
          if (settled) {
            return;
          }
          armHardTimer();
          const buf = Buffer.from(text, "utf8");
          const maxBytes = dataBytes.byteLength;
          if (buf.byteLength > maxBytes) {
            const errBuf = Buffer.from("Host bridge response exceeds buffer size", "utf8");
            errBuf.copy(dataBytes, 0, 0, Math.min(errBuf.byteLength, maxBytes));
            Atomics.store(ctrl, 1, Math.min(errBuf.byteLength, maxBytes));
            Atomics.store(ctrl, 0, 2);
            Atomics.notify(ctrl, 0, 1);
            return;
          }
          buf.copy(dataBytes, 0);
          Atomics.store(ctrl, 1, buf.byteLength);
          Atomics.store(ctrl, 0, status);
          Atomics.notify(ctrl, 0, 1);
        };

        if (!handler) {
          writeResponse(2, `Unknown host method "${method}"`);
          return;
        }

        let parsedArgs: unknown;
        try {
          parsedArgs = typed.argsJson ? (JSON.parse(typed.argsJson) as unknown) : null;
        } catch {
          writeResponse(2, "Invalid JSON arguments for host call");
          return;
        }

        pauseHardTimer();
        void handler(parsedArgs)
          .then((result) => {
            writeResponse(1, JSON.stringify(result ?? null));
          })
          .catch((err: unknown) => {
            const errObj =
              typeof err === "object" && err !== null ? (err as Record<string, unknown>) : null;
            if (errObj && typeof errObj.code === "string") {
              const payload = {
                code: errObj.code,
                message: err instanceof Error ? err.message : String(err),
                statusCode: typeof errObj.statusCode === "number" ? errObj.statusCode : 400,
                ...(Array.isArray(errObj.details) ? { details: errObj.details } : {}),
              };
              writeResponse(2, `${HOST_ERR_PREFIX}${JSON.stringify(payload)}`);
              return;
            }
            writeResponse(2, err instanceof Error ? err.message : String(err));
          });
      }
    });

    worker.on("error", (err: unknown) => {
      finish({
        status: "error",
        result: null,
        logs: [],
        durationMs: Date.now() - startedAt,
        errorCode: "SCRIPT_RUNTIME_ERROR",
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    });

    worker.on("exit", (code) => {
      if (!settled) {
        finish({
          status: "error",
          result: null,
          logs: [],
          durationMs: Date.now() - startedAt,
          errorCode: "SCRIPT_RUNTIME_ERROR",
          errorMessage: `Script worker exited unexpectedly with code ${code}`,
        });
      }
    });
  });
}
