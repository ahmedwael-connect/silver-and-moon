import fs from "node:fs";
import process from "node:process";
import {
  canonicalizeSmappJson,
  SMAPP_LICENSE_FORMAT_VERSION,
  SmappLicensePayloadSchema,
  type SmappLicenseToken,
} from "@erp/shared";
import { signLicenseToken } from "../packages/crypto.js";

function readFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

function loadPemOrInline(value: string): string {
  if (value.includes("BEGIN")) {
    return value;
  }
  return fs.readFileSync(value, "utf8");
}

export async function runPackageLicenseCli(args: string[]): Promise<SmappLicenseToken> {
  const appApiName = readFlag(args, "--app");
  const licensee = readFlag(args, "--licensee");
  const keyId = readFlag(args, "--key-id");
  const privateKeyArg = readFlag(args, "--private-key");
  const expiresAt = readFlag(args, "--expires-at");
  const maxCompaniesRaw = readFlag(args, "--max-companies");
  const outFile = readFlag(args, "--out");

  if (!appApiName || !licensee || !keyId || !privateKeyArg) {
    throw new Error(
      "Usage: package:license --app <apiName> --licensee <name> --key-id <id> --private-key <pem-or-path> [--expires-at <iso>] [--max-companies <n>] [--out <file>]",
    );
  }

  const maxCompanies =
    maxCompaniesRaw !== undefined ? Number.parseInt(maxCompaniesRaw, 10) : undefined;

  const payload = SmappLicensePayloadSchema.parse({
    formatVersion: SMAPP_LICENSE_FORMAT_VERSION,
    appApiName,
    licensee,
    issuedAt: new Date().toISOString(),
    ...(expiresAt ? { expiresAt } : {}),
    ...(maxCompanies !== undefined ? { maxCompanies } : {}),
  });

  const privateKeyPem = loadPemOrInline(privateKeyArg);
  const token = signLicenseToken(payload, { keyId, privateKeyPem });
  const output = canonicalizeSmappJson(token);

  if (outFile) {
    fs.writeFileSync(outFile, `${output}\n`, "utf8");
  } else {
    process.stdout.write(`${output}\n`);
  }

  return token;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runPackageLicenseCli(process.argv.slice(2)).catch((err) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
