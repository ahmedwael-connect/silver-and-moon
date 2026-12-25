import console from "node:console";
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const ROOT_DIR = resolve(import.meta.dirname, "..");
const SRC_ROOT = join(ROOT_DIR, "starter-apps-src");
const OUT_ROOT = join(ROOT_DIR, "starter-apps");

async function main() {
  const cliEntry = join(ROOT_DIR, "packages", "cli", "dist", "index.js");
  if (!existsSync(cliEntry)) {
    throw new Error(
      `Missing ${cliEntry}. Build @silvermoon/cli first (pnpm --filter @silvermoon/cli build).`,
    );
  }
  const { runBuild } = await import(pathToFileURL(cliEntry).href);

  const entries = readdirSync(SRC_ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  for (const appName of entries) {
    const appDir = join(SRC_ROOT, appName);
    if (!existsSync(join(appDir, "app.ts"))) continue;
    const outFile = join(OUT_ROOT, `${appName}-2.4.0.smapp`);
    const result = await runBuild({ appDir, outFile });
    console.log(
      `Built ${result.pkg.manifest.apiName}@${result.pkg.manifest.version} -> starter-apps/${appName}-2.4.0.smapp (${result.bytes} bytes)`,
    );
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
