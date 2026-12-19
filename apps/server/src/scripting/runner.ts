import type { SdkVersion } from "@erp/shared";
import { getDefaultScriptWorkerPool, type ScriptWorkerPool } from "./worker-pool.js";
import type { SandboxWorkerResult } from "./worker.js";

export const DEFAULT_SCRIPT_TIMEOUT_MS = 500;
export const DEFAULT_SCRIPT_MEMORY_LIMIT_BYTES = 16 * 1024 * 1024;
export const DEFAULT_SCRIPT_MAX_STACK_BYTES = 256 * 1024;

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
  pool?: ScriptWorkerPool;
}

export async function runSandboxedScript(
  options: RunSandboxedScriptOptions,
): Promise<SandboxWorkerResult> {
  const pool = options.pool ?? getDefaultScriptWorkerPool();
  return pool.execute({
    compiledJs: options.compiledJs,
    ctxJson: JSON.stringify(options.ctx),
    nowIso: options.nowIso ?? new Date().toISOString(),
    timeoutMs: options.timeoutMs ?? DEFAULT_SCRIPT_TIMEOUT_MS,
    memoryLimitBytes: options.memoryLimitBytes ?? DEFAULT_SCRIPT_MEMORY_LIMIT_BYTES,
    maxStackSizeBytes: options.maxStackSizeBytes ?? DEFAULT_SCRIPT_MAX_STACK_BYTES,
    ...(options.hostHandlers ? { hostHandlers: options.hostHandlers } : {}),
    ...(options.sdkVersion !== undefined ? { sdkVersion: options.sdkVersion } : {}),
    ...(options.platformVersion !== undefined ? { platformVersion: options.platformVersion } : {}),
  });
}
