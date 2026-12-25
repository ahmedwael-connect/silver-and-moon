import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { canonicalizeSmappJson, SmappPackageSchema, type SmappPackage } from "@erp/shared";
import { compileAppDefinition } from "@silvermoon/sdk";
import { loadAppDefinition } from "../loader.js";

export interface BuildOptions {
  readonly appDir?: string;
  readonly outFile?: string;
}

export interface BuildResult {
  readonly outPath: string;
  readonly pkg: SmappPackage;
  readonly bytes: number;
}

export async function runBuild(options: BuildOptions = {}): Promise<BuildResult> {
  const dir = resolve(options.appDir ?? process.cwd());
  const appDef = await loadAppDefinition(dir);
  const compiled = compileAppDefinition(appDef);
  const pkg = SmappPackageSchema.parse(compiled);
  const json = canonicalizeSmappJson(pkg) + "\n";

  const outPath = options.outFile
    ? resolve(options.outFile)
    : join(dir, `${pkg.manifest.apiName}-${pkg.manifest.version}.smapp`);

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, json, "utf8");

  return {
    outPath,
    pkg,
    bytes: Buffer.byteLength(json, "utf8"),
  };
}
