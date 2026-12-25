import { watch } from "node:fs";
import { resolve } from "node:path";
import { PackageApplyResponseSchema, type PackageApplyResponse } from "@erp/shared";
import { compileAppDefinition } from "@silvermoon/sdk";
import { loadAppDefinition } from "../loader.js";
import { normalizeServerUrl } from "./diff.js";

export interface DevOptions {
  readonly appDir?: string;
  readonly url: string;
  readonly token: string;
  readonly debounceMs?: number;
  readonly allowDowngrade?: boolean;
  readonly confirmWarnings?: boolean;
  readonly applyPermissions?: boolean;
  readonly fetchFn?: typeof fetch;
  readonly onLog?: (message: string) => void;
}

export async function applyPackage(options: DevOptions): Promise<PackageApplyResponse> {
  const dir = resolve(options.appDir ?? process.cwd());
  const appDef = await loadAppDefinition(dir);
  const pkg = compileAppDefinition(appDef);
  const fetchImpl = options.fetchFn ?? fetch;
  const endpoint = `${normalizeServerUrl(options.url)}/meta/packages/apply`;

  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${options.token}`,
    },
    body: JSON.stringify({
      package: pkg,
      allowDowngrade: options.allowDowngrade ?? false,
      confirmWarnings: options.confirmWarnings ?? false,
      applyPermissions: options.applyPermissions ?? false,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Apply request failed (${response.status}): ${errText}`);
  }

  return PackageApplyResponseSchema.parse(await response.json());
}

export async function runDev(options: DevOptions): Promise<void> {
  const dir = resolve(options.appDir ?? process.cwd());
  const debounceMs = options.debounceMs ?? 250;
  const log = options.onLog ?? ((msg: string) => process.stdout.write(`${msg}\n`));

  const pushOnce = async (reason: string): Promise<void> => {
    try {
      const result = await applyPackage(options);
      log(
        `[sm dev] (${reason}) applied ${result.plan.appApiName}@${result.plan.incomingVersion} (${result.plan.mode})`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log(`[sm dev] (${reason}) ERROR: ${msg}`);
    }
  };

  await pushOnce("initial");
  log(`[sm dev] watching ${dir} for changes... (Ctrl+C to stop)`);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const watcher = watch(dir, { recursive: true }, (_event, filename) => {
    if (!filename) return;
    if (!filename.endsWith(".ts") && !filename.endsWith(".mts") && !filename.endsWith(".cts")) {
      return;
    }
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      void pushOnce(`changed ${filename}`);
    }, debounceMs);
  });

  await new Promise<void>((resolveStop) => {
    const stop = (): void => {
      if (timer) clearTimeout(timer);
      watcher.close();
      resolveStop();
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
}
