import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { AppDefinition } from "@silvermoon/sdk";
import { build, type Plugin } from "esbuild";

function resolvePackageFileUrl(specifier: string): string {
  return import.meta.resolve(specifier);
}

function createWorkspaceExternalPlugin(): Plugin {
  const sdkUrl = resolvePackageFileUrl("@silvermoon/sdk");
  const sharedUrl = resolvePackageFileUrl("@erp/shared");

  return {
    name: "silvermoon-workspace-external",
    setup(pluginBuild) {
      pluginBuild.onResolve({ filter: /^@silvermoon\/sdk$/ }, () => ({
        path: sdkUrl,
        external: true,
      }));
      pluginBuild.onResolve({ filter: /^@erp\/shared$/ }, () => ({
        path: sharedUrl,
        external: true,
      }));
    },
  };
}

function isAppDefinition(value: unknown): value is AppDefinition {
  if (!value || typeof value !== "object") return false;
  const rec = value as Record<string, unknown>;
  return (
    rec._kind === "app" &&
    typeof rec.apiName === "string" &&
    typeof rec.label === "string" &&
    typeof rec.version === "string"
  );
}

/**
 * Bundles `<appDir>/app.ts` with esbuild into a temporary ESM module, imports
 * its default export (`AppDefinition`), and cleans up the temp directory in
 * `finally`.
 */
export async function loadAppDefinition(appDir: string): Promise<AppDefinition> {
  const resolvedDir = resolve(appDir);
  const entryPath = existsSync(join(resolvedDir, "app.ts"))
    ? join(resolvedDir, "app.ts")
    : join(resolvedDir, "src", "app.ts");

  if (!existsSync(entryPath)) {
    throw new Error(`No app.ts entry file found in "${resolvedDir}"`);
  }

  const tempDir = mkdtempSync(join(tmpdir(), "sm-cli-"));
  const outFile = join(tempDir, "bundle.mjs");

  try {
    const result = await build({
      entryPoints: [entryPath],
      bundle: true,
      platform: "node",
      format: "esm",
      target: "es2022",
      write: false,
      plugins: [createWorkspaceExternalPlugin()],
      logLevel: "silent",
    });

    const outputFile = result.outputFiles[0];
    if (!outputFile) {
      throw new Error(`esbuild produced no output for "${entryPath}"`);
    }

    writeFileSync(outFile, outputFile.text, "utf8");
    const mod = (await import(pathToFileURL(outFile).href)) as { default?: unknown };
    if (!isAppDefinition(mod.default)) {
      throw new Error(`Entry file "${entryPath}" must default-export the result of defineApp(...)`);
    }
    return mod.default;
  } finally {
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup
    }
  }
}

/**
 * Returns the filesystem path to the `@silvermoon/cli` package directory.
 */
export function getCliPackageDir(): string {
  return resolve(fileURLToPath(new URL("..", import.meta.url)));
}
