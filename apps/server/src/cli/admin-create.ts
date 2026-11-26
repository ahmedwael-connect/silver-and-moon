import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { UserService } from "../auth/users.js";
import { loadConfig } from "../config.js";
import { createDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";

function loadLocalEnvFile(): void {
  if (process.env.NODE_ENV === "test" || process.env.NODE_ENV === "production") {
    return;
  }
  const envPath = resolve(process.cwd(), "../../.env");
  if (existsSync(envPath) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(envPath);
  }
}

interface ParsedArgs {
  email: string;
  name: string;
  passwordStdin: boolean;
}

function parseArgs(argv: string[]): ParsedArgs {
  let email = "";
  let name = "";
  let passwordStdin = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--email" && i + 1 < argv.length) {
      email = argv[i + 1] ?? "";
      i += 1;
    } else if (arg === "--name" && i + 1 < argv.length) {
      name = argv[i + 1] ?? "";
      i += 1;
    } else if (arg === "--password-stdin") {
      passwordStdin = true;
    } else if (arg?.startsWith("--password")) {
      throw new Error("Passing password in command-line arguments is forbidden");
    }
  }

  if (!email) {
    throw new Error("--email is required");
  }
  if (!name) {
    name = email.split("@")[0] || "Admin";
  }

  return { email, name, passwordStdin };
}

async function promptPasswordHidden(): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new Error("Use --password-stdin when stdin is not a TTY");
  }

  return new Promise((resolvePromise, reject) => {
    const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: true });
    process.stderr.write("Password: ");
    const onData = (charBuf: Buffer): void => {
      const ch = charBuf.toString("utf8");
      if (ch === "\n" || ch === "\r" || ch === "\u0004") {
        process.stdin.removeListener("data", onData);
      }
    };
    process.stdin.on("data", onData);
    rl.question("", (answer) => {
      rl.close();
      process.stderr.write("\n");
      resolvePromise(answer);
    });
    rl.on("error", reject);
  });
}

async function main(): Promise<void> {
  loadLocalEnvFile();
  const args = parseArgs(process.argv.slice(2));
  const password = args.passwordStdin
    ? readFileSync(0, "utf8").replace(/\r?\n$/, "")
    : await promptPasswordHidden();

  const config = loadConfig();
  const db = createDb(config.DATABASE_URL);
  try {
    await runMigrations(db);
    const scryptN = Number(process.env.SCRYPT_N ?? 131_072);
    const users = new UserService(db, scryptN);
    const created = await users.createUser({
      email: args.email,
      displayName: args.name,
      password,
      roles: ["admin"],
    });
    process.stdout.write(`Created admin user ${created.id} (${created.email})\n`);
  } finally {
    await db.destroy();
  }
}

main().catch((err: unknown) => {
  const msg = err instanceof Error ? err.message : String(err);
  process.stderr.write(`Error: ${msg}\n`);
  process.exit(1);
});
