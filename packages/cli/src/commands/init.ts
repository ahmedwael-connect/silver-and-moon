import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { ApiNameSchema } from "@erp/shared";

export interface InitOptions {
  readonly appName: string;
  readonly parentDir?: string;
}

function titleCase(apiName: string): string {
  return apiName
    .split("_")
    .filter((p) => p.length > 0)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
}

function assertInsideBase(baseDir: string, targetPath: string): void {
  const normalizedBase = baseDir.endsWith(sep) ? baseDir : `${baseDir}${sep}`;
  if (targetPath !== baseDir && !targetPath.startsWith(normalizedBase)) {
    throw new Error(`Refusing to write outside target directory: "${targetPath}"`);
  }
}

export function runInit(options: InitOptions): string {
  const parsed = ApiNameSchema.safeParse(options.appName);
  if (!parsed.success) {
    throw new Error(
      `Invalid app name "${options.appName}": ${parsed.error.issues[0]?.message ?? "must match ApiNameSchema"}`,
    );
  }
  const apiName = parsed.data;
  const label = titleCase(apiName);
  const baseDir = resolve(options.parentDir ?? process.cwd());
  const appDir = resolve(baseDir, apiName);
  assertInsideBase(baseDir, appDir);

  if (existsSync(appDir)) {
    throw new Error(`Directory already exists: "${appDir}"`);
  }

  mkdirSync(join(appDir, "models"), { recursive: true });

  const files: Record<string, string> = {
    "package.json":
      JSON.stringify(
        {
          name: `@silvermoon-app/${apiName}`,
          version: "1.0.0",
          private: true,
          type: "module",
          scripts: {
            build: "sm build .",
            typecheck: "tsc --noEmit",
          },
          dependencies: {
            "@silvermoon/sdk": "workspace:*",
          },
        },
        null,
        2,
      ) + "\n",
    "tsconfig.json":
      JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            module: "ESNext",
            moduleResolution: "bundler",
            strict: true,
            noEmit: true,
            skipLibCheck: true,
          },
          include: ["./**/*.ts"],
        },
        null,
        2,
      ) + "\n",
    "models/item.ts": [
      `import { defineModel, field } from "@silvermoon/sdk";`,
      ``,
      `export const itemModel = defineModel("item", {`,
      `  label: "Item",`,
      `  scope: "company",`,
      `  fields: {`,
      `    code: field.string("Code", {`,
      `      required: true,`,
      `      unique: true,`,
      `      sequence: "ITM-{YYYY}-{####}",`,
      `    }),`,
      `    name: field.string("Name", { required: true }),`,
      `    active: field.boolean("Active", { defaultValue: true }),`,
      `  },`,
      `});`,
      ``,
    ].join("\n"),
    "app.ts": [
      `import { defineApp } from "@silvermoon/sdk";`,
      `import { itemModel } from "./models/item.js";`,
      ``,
      `export default defineApp({`,
      `  apiName: ${JSON.stringify(apiName)},`,
      `  label: ${JSON.stringify(label)},`,
      `  version: "1.0.0",`,
      `  sdkVersion: "2.0",`,
      `  description: ${JSON.stringify(`${label} Silver & Moon app`)},`,
      `  models: [itemModel],`,
      `});`,
      ``,
    ].join("\n"),
  };

  for (const [relPath, content] of Object.entries(files)) {
    const absPath = resolve(appDir, relPath);
    assertInsideBase(appDir, absPath);
    writeFileSync(absPath, content, "utf8");
  }

  return appDir;
}
