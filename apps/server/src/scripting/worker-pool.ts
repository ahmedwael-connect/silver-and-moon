import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import type { SandboxWorkerData, SandboxWorkerResult } from "./worker.js";

export const DEFAULT_SCRIPT_WORKER_POOL_SIZE = 4;
const MIN_POOL_SIZE = 1;
const MAX_POOL_SIZE = 32;
const MAX_REENTRANT_OVERFLOW = 32;
const HOST_BRIDGE_BUFFER_BYTES = 1024 * 1024;
const HOST_ERR_PREFIX = "__HOST_ERR__:";

export type WorkerHostBridgeHandler = (args: unknown) => Promise<unknown>;

export interface WorkerPoolExecuteOptions {
  compiledJs: string;
  ctxJson: string;
  nowIso: string;
  timeoutMs: number;
  memoryLimitBytes: number;
  maxStackSizeBytes: number;
  hostHandlers?: Record<string, WorkerHostBridgeHandler>;
  sdkVersion?: SandboxWorkerData["sdkVersion"];
  platformVersion?: string;
}

export interface ScriptWorkerPoolStats {
  size: number;
  activeWorkers: number;
  idleWorkers: number;
  busyWorkers: number;
  queuedTasks: number;
  spawnedCount: number;
  terminatedCount: number;
}

export interface ScriptWorkerPoolOptions {
  size?: number;
}

function clampPoolSize(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw)) {
    return DEFAULT_SCRIPT_WORKER_POOL_SIZE;
  }
  return Math.max(MIN_POOL_SIZE, Math.min(MAX_POOL_SIZE, Math.floor(raw)));
}

function readEnvPoolSize(): number {
  const raw = process.env.SCRIPT_WORKER_POOL_SIZE;
  if (raw === undefined || raw.trim() === "") {
    return DEFAULT_SCRIPT_WORKER_POOL_SIZE;
  }
  return clampPoolSize(Number(raw));
}

export function resolveWorkerSpec(): { url: URL; execArgv: string[] } {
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

interface WorkerSlot {
  worker: Worker;
  isTsx: boolean;
  ephemeral: boolean;
  warm: boolean;
  busy: boolean;
  dead: boolean;
  currentTaskId: number | null;
  onMessage: ((msg: unknown) => void) | null;
  onCrash: ((reason: string) => void) | null;
}

interface QueuedTask {
  options: WorkerPoolExecuteOptions;
  resolve: (result: SandboxWorkerResult) => void;
}

export class ScriptWorkerPool {
  private readonly maxSize: number;
  private readonly slots = new Set<WorkerSlot>();
  private readonly queue: QueuedTask[] = [];
  private readonly callContext = new AsyncLocalStorage<number>();
  private nextTaskId = 1;
  private closed = false;
  private spawnedCount = 0;
  private terminatedCount = 0;

  constructor(options: ScriptWorkerPoolOptions = {}) {
    this.maxSize = clampPoolSize(options.size ?? readEnvPoolSize());
  }

  getSize(): number {
    return this.maxSize;
  }

  isClosed(): boolean {
    return this.closed;
  }

  getStats(): ScriptWorkerPoolStats {
    let busyWorkers = 0;
    let idleWorkers = 0;
    for (const slot of this.slots) {
      if (slot.busy) busyWorkers += 1;
      else idleWorkers += 1;
    }
    return {
      size: this.maxSize,
      activeWorkers: this.slots.size,
      idleWorkers,
      busyWorkers,
      queuedTasks: this.queue.length,
      spawnedCount: this.spawnedCount,
      terminatedCount: this.terminatedCount,
    };
  }

  execute(options: WorkerPoolExecuteOptions): Promise<SandboxWorkerResult> {
    if (this.closed) {
      return Promise.resolve({
        status: "error",
        result: null,
        logs: [],
        durationMs: 0,
        errorCode: "SCRIPT_RUNTIME_ERROR",
        errorMessage: "Script worker pool is closed",
      });
    }

    const depth = this.callContext.getStore() ?? 0;
    return new Promise<SandboxWorkerResult>((resolve) => {
      const slot = this.acquireSlot(depth > 0);
      if (slot) {
        this.runOnSlot(slot, options, depth, resolve);
      } else {
        this.queue.push({ options, resolve });
      }
    });
  }

  private acquireSlot(allowReentrantOverflow = false): WorkerSlot | null {
    for (const slot of this.slots) {
      if (!slot.busy && !slot.dead) {
        slot.busy = true;
        return slot;
      }
    }
    if (this.slots.size < this.maxSize) {
      const slot = this.spawnSlot(false);
      slot.busy = true;
      return slot;
    }
    if (allowReentrantOverflow && this.slots.size < this.maxSize + MAX_REENTRANT_OVERFLOW) {
      // Nested hook invocations run while their outer worker is blocked in Atomics.wait;
      // allow a bounded ephemeral overflow worker to prevent pool starvation deadlocks.
      const slot = this.spawnSlot(true);
      slot.busy = true;
      return slot;
    }
    return null;
  }

  private spawnSlot(ephemeral: boolean): WorkerSlot {
    const { url, execArgv } = resolveWorkerSpec();
    const worker = new Worker(url, {
      workerData: { poolMode: true },
      execArgv,
    });
    this.spawnedCount += 1;

    const slot: WorkerSlot = {
      worker,
      isTsx: execArgv.includes("tsx"),
      ephemeral,
      warm: false,
      busy: false,
      dead: false,
      currentTaskId: null,
      onMessage: null,
      onCrash: null,
    };

    worker.on("message", (msg: unknown) => {
      if (slot.onMessage) {
        slot.onMessage(msg);
      }
    });

    worker.on("error", (err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      const onCrash = slot.onCrash;
      slot.onCrash = null;
      slot.onMessage = null;
      this.destroySlot(slot);
      if (onCrash) {
        onCrash(message);
      }
    });

    worker.on("exit", (code) => {
      const onCrash = slot.onCrash;
      slot.onCrash = null;
      slot.onMessage = null;
      this.destroySlot(slot);
      if (onCrash) {
        onCrash(`Script worker exited unexpectedly with code ${code}`);
      }
    });

    this.slots.add(slot);
    return slot;
  }

  private destroySlot(slot: WorkerSlot): Promise<number> | null {
    if (slot.dead) {
      return null;
    }
    slot.dead = true;
    slot.busy = false;
    slot.currentTaskId = null;
    slot.onMessage = null;
    slot.onCrash = null;
    this.slots.delete(slot);
    this.terminatedCount += 1;
    return slot.worker.terminate().catch(() => 0);
  }

  private releaseSlot(slot: WorkerSlot): void {
    if (slot.dead) {
      this.drainQueue();
      return;
    }
    slot.currentTaskId = null;
    slot.onMessage = null;
    slot.onCrash = null;

    if (this.closed || slot.ephemeral) {
      void this.destroySlot(slot);
      if (!this.closed) {
        this.drainQueue();
      }
      return;
    }

    const next = this.queue.shift();
    if (next) {
      slot.busy = true;
      this.runOnSlot(slot, next.options, 0, next.resolve);
      return;
    }

    slot.busy = false;
    slot.worker.unref();
  }

  private drainQueue(): void {
    while (!this.closed && this.queue.length > 0) {
      const slot = this.acquireSlot(false);
      if (!slot) {
        return;
      }
      const next = this.queue.shift();
      if (!next) {
        slot.busy = false;
        slot.worker.unref();
        return;
      }
      this.runOnSlot(slot, next.options, 0, next.resolve);
    }
  }

  private runOnSlot(
    slot: WorkerSlot,
    options: WorkerPoolExecuteOptions,
    depth: number,
    resolve: (result: SandboxWorkerResult) => void,
  ): void {
    const taskId = this.nextTaskId++;
    slot.currentTaskId = taskId;
    slot.worker.ref();

    const sab = options.hostHandlers ? new SharedArrayBuffer(HOST_BRIDGE_BUFFER_BYTES) : null;
    const workerData: SandboxWorkerData = {
      compiledJs: options.compiledJs,
      ctxJson: options.ctxJson,
      nowIso: options.nowIso,
      timeoutMs: options.timeoutMs,
      memoryLimitBytes: options.memoryLimitBytes,
      maxStackSizeBytes: options.maxStackSizeBytes,
      sab,
      ...(options.sdkVersion !== undefined ? { sdkVersion: options.sdkVersion } : {}),
      ...(options.platformVersion !== undefined
        ? { platformVersion: options.platformVersion }
        : {}),
    };

    let settled = false;
    const startedAt = Date.now();
    let hardTimer: NodeJS.Timeout | null = null;

    // Allow extra wall-clock headroom for cold `--import tsx` + QuickJS WASM
    // worker boot under concurrent CI CPU load without relaxing QuickJS CPU limits.
    const startupBufferMs = slot.warm ? (slot.isTsx ? 1000 : 500) : slot.isTsx ? 4500 : 1500;
    const hardTimeoutMs = options.timeoutMs + startupBufferMs;

    const pauseHardTimer = (): void => {
      if (hardTimer) {
        clearTimeout(hardTimer);
        hardTimer = null;
      }
    };

    const finish = (res: SandboxWorkerResult, recycleWorker: boolean): void => {
      if (settled) {
        return;
      }
      settled = true;
      pauseHardTimer();
      slot.onMessage = null;
      slot.onCrash = null;

      if (recycleWorker) {
        void this.destroySlot(slot);
        this.drainQueue();
      } else {
        slot.warm = true;
        this.releaseSlot(slot);
      }
      resolve(res);
    };

    const armHardTimer = (): void => {
      pauseHardTimer();
      hardTimer = setTimeout(() => {
        finish(
          {
            status: "timeout",
            result: null,
            logs: [],
            durationMs: Date.now() - startedAt,
            errorCode: "SCRIPT_TIMEOUT",
            errorMessage: `Script worker exceeded hard timeout (${hardTimeoutMs}ms)`,
          },
          true,
        );
      }, hardTimeoutMs);
    };

    slot.onCrash = (reason: string) => {
      finish(
        {
          status: "error",
          result: null,
          logs: [],
          durationMs: Date.now() - startedAt,
          errorCode: "SCRIPT_RUNTIME_ERROR",
          errorMessage: reason,
        },
        true,
      );
    };

    slot.onMessage = (msg: unknown) => {
      if (typeof msg !== "object" || msg === null || !("type" in msg)) {
        return;
      }
      const typed = msg as {
        type: string;
        id?: number;
        payload?: SandboxWorkerResult;
        method?: string;
        argsJson?: string;
      };

      if (typed.type === "ready") {
        return;
      }
      if (typed.id !== undefined && typed.id !== taskId) {
        return;
      }

      if (typed.type === "result" && typed.payload) {
        const shouldRecycle =
          typed.payload.status === "timeout" || typed.payload.status === "memory_limit";
        finish(typed.payload, shouldRecycle);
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
        void this.callContext
          .run(depth + 1, () => handler(parsedArgs))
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
    };

    armHardTimer();
    try {
      slot.worker.postMessage({ type: "execute", id: taskId, data: workerData });
    } catch (err) {
      finish(
        {
          status: "error",
          result: null,
          logs: [],
          durationMs: Date.now() - startedAt,
          errorCode: "SCRIPT_RUNTIME_ERROR",
          errorMessage: err instanceof Error ? err.message : String(err),
        },
        true,
      );
    }
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;

    while (this.queue.length > 0) {
      const task = this.queue.shift();
      task?.resolve({
        status: "error",
        result: null,
        logs: [],
        durationMs: 0,
        errorCode: "SCRIPT_RUNTIME_ERROR",
        errorMessage: "Script worker pool shutting down",
      });
    }

    const activeSlots = Array.from(this.slots);
    const terminations: Promise<number>[] = [];
    for (const slot of activeSlots) {
      const p = this.destroySlot(slot);
      if (p) {
        terminations.push(p);
      }
    }
    await Promise.all(terminations);
  }
}

let defaultPool: ScriptWorkerPool | null = null;

export function getDefaultScriptWorkerPool(): ScriptWorkerPool {
  if (!defaultPool || defaultPool.isClosed()) {
    defaultPool = new ScriptWorkerPool();
  }
  return defaultPool;
}

export function setDefaultScriptWorkerPool(pool: ScriptWorkerPool | null): void {
  defaultPool = pool;
}

export async function closeDefaultScriptWorkerPool(): Promise<void> {
  if (defaultPool) {
    const pool = defaultPool;
    defaultPool = null;
    await pool.close();
  }
}
