import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { generateEd25519Keypair } from "../packages/crypto.js";

function readFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

export async function runPackageKeygenCli(args: string[]): Promise<void> {
  const outDir = readFlag(args, "--out-dir");
  const keypair = generateEd25519Keypair();

  if (outDir) {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, `${keypair.keyId}.pub.pem`), keypair.publicKeyPem, "utf8");
    fs.writeFileSync(path.join(outDir, `${keypair.keyId}.priv.pem`), keypair.privateKeyPem, {
      encoding: "utf8",
      mode: 0o600,
    });
  }

  process.stdout.write(`${JSON.stringify(keypair, null, 2)}\n`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runPackageKeygenCli(process.argv.slice(2)).catch((err) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
