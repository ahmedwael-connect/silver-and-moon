import fs from "node:fs";
import process from "node:process";
import { canonicalizeSmappJson, SmappPackageSchema, type SmappPackage } from "@erp/shared";
import { signSmappPackage } from "../packages/crypto.js";
import { compileScriptSource } from "../scripting/compiler.js";

function readFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

function hasFlag(args: string[], flag: string): boolean {
  return args.includes(flag);
}

function loadPemOrInline(value: string): string {
  if (value.includes("BEGIN")) {
    return value;
  }
  return fs.readFileSync(value, "utf8");
}

export async function runPackageSignCli(args: string[]): Promise<SmappPackage> {
  const inFile = readFlag(args, "--in");
  const outFile = readFlag(args, "--out");
  const keyId = readFlag(args, "--key-id");
  const publisher = readFlag(args, "--publisher");
  const privateKeyArg = readFlag(args, "--private-key");
  const locked = hasFlag(args, "--locked");
  const sealScripts = hasFlag(args, "--seal-scripts");
  const requiresLicense = hasFlag(args, "--requires-license");

  if (!inFile || !keyId || !publisher || !privateKeyArg) {
    throw new Error(
      "Usage: package:sign --in <file> --key-id <id> --publisher <name> --private-key <pem-or-path> [--out <file>] [--locked] [--seal-scripts] [--requires-license]",
    );
  }

  const rawJson = JSON.parse(fs.readFileSync(inFile, "utf8")) as unknown;
  const parsed = SmappPackageSchema.parse(rawJson);

  let pkg: SmappPackage = parsed;
  if (sealScripts && pkg.scripts.length > 0) {
    const sealedScripts = await Promise.all(
      pkg.scripts.map(async (sc) => {
        if (sc.sealed && sc.compiledJs) {
          return {
            name: sc.name,
            label: sc.label,
            trigger: sc.trigger,
            ...(sc.modelApiName !== undefined ? { modelApiName: sc.modelApiName } : {}),
            ...(sc.watchFields !== undefined ? { watchFields: sc.watchFields } : {}),
            sealed: true,
            compiledJs: sc.compiledJs,
            enabled: sc.enabled,
          };
        }
        const compiledJs = await compileScriptSource(sc.sourceTs ?? "");
        return {
          name: sc.name,
          label: sc.label,
          trigger: sc.trigger,
          ...(sc.modelApiName !== undefined ? { modelApiName: sc.modelApiName } : {}),
          ...(sc.watchFields !== undefined ? { watchFields: sc.watchFields } : {}),
          sealed: true,
          compiledJs,
          enabled: sc.enabled,
        };
      }),
    );
    pkg = { ...pkg, scripts: sealedScripts };
  }

  const privateKeyPem = loadPemOrInline(privateKeyArg);
  const signed = signSmappPackage(pkg, {
    keyId,
    publisher,
    privateKeyPem,
    locked,
    requiresLicense,
  });

  const output = canonicalizeSmappJson(signed);
  if (outFile) {
    fs.writeFileSync(outFile, `${output}\n`, "utf8");
  } else {
    process.stdout.write(`${output}\n`);
  }

  return signed;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runPackageSignCli(process.argv.slice(2)).catch((err) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
