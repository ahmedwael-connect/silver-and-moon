#!/usr/bin/env node
import { parseArgs } from "node:util";
import { runBuild } from "./commands/build.js";
import { runDev } from "./commands/dev.js";
import { runDiff } from "./commands/diff.js";
import { runInit } from "./commands/init.js";
import { runPull } from "./commands/pull.js";

const HELP_TEXT = `Silver & Moon CLI (sm) v2.4.0

Usage:
  sm init <app-name> [--dir <parent>]
  sm build [dir] [--out <file.smapp>]
  sm diff [dir] --url <server> --token <key>
  sm dev [dir] --url <server> --token <key>
  sm pull <source> [--out <dir>] [--url <server> --token <key>]
  sm --help
`;

function requireOption(value: string | undefined, flag: string): string {
  if (!value || value.trim().length === 0) {
    throw new Error(`Missing required option ${flag}`);
  }
  return value.trim();
}

export async function main(argv: readonly string[] = process.argv.slice(2)): Promise<void> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h", default: false },
      dir: { type: "string" },
      out: { type: "string", short: "o" },
      url: { type: "string" },
      token: { type: "string" },
      "allow-downgrade": { type: "boolean", default: false },
      "confirm-warnings": { type: "boolean", default: false },
      "apply-permissions": { type: "boolean", default: false },
    },
  });

  if (values.help || positionals.length === 0) {
    process.stdout.write(HELP_TEXT);
    return;
  }

  const [command, target] = positionals;

  switch (command) {
    case "init": {
      if (!target) {
        throw new Error("Usage: sm init <app-name> [--dir <parent>]");
      }
      const created = runInit({ appName: target, parentDir: values.dir });
      process.stdout.write(`Scaffolded app at ${created}\n`);
      return;
    }
    case "build": {
      const result = await runBuild({
        appDir: target ?? values.dir ?? process.cwd(),
        outFile: values.out,
      });
      process.stdout.write(
        `Built ${result.pkg.manifest.apiName}@${result.pkg.manifest.version} -> ${result.outPath} (${result.bytes} bytes)\n`,
      );
      return;
    }
    case "diff": {
      const result = await runDiff({
        appDir: target ?? values.dir ?? process.cwd(),
        url: requireOption(values.url, "--url"),
        token: requireOption(values.token, "--token"),
        allowDowngrade: values["allow-downgrade"],
      });
      process.stdout.write(`${result.summary}\n`);
      return;
    }
    case "dev": {
      await runDev({
        appDir: target ?? values.dir ?? process.cwd(),
        url: requireOption(values.url, "--url"),
        token: requireOption(values.token, "--token"),
        allowDowngrade: values["allow-downgrade"],
        confirmWarnings: values["confirm-warnings"],
        applyPermissions: values["apply-permissions"],
      });
      return;
    }
    case "pull": {
      if (!target) {
        throw new Error("Usage: sm pull <source> [--out <dir>] [--url <server> --token <key>]");
      }
      const result = await runPull({
        source: target,
        outDir: values.out,
        url: values.url,
        token: values.token,
      });
      process.stdout.write(
        `Pulled ${result.pkg.manifest.apiName}@${result.pkg.manifest.version} into ${result.outDir} (${result.filesWritten.length} files)\n`,
      );
      return;
    }
    default:
      throw new Error(`Unknown command "${command}". Run "sm --help" for usage.`);
  }
}

export { runBuild, runDev, runDiff, runInit, runPull };
export { loadAppDefinition } from "./loader.js";

const isDirectExecution =
  process.argv[1] !== undefined && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/"));

if (isDirectExecution) {
  main().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`Error: ${message}\n`);
    process.exitCode = 1;
  });
}
