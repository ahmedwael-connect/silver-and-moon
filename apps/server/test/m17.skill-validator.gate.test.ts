import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { PLATFORM_VERSION } from "@erp/shared";
import { describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, "../../..");
const VALIDATOR_PATH = path.join(
  REPO_ROOT,
  "skills",
  "silver-and-moon",
  "scripts",
  "validate-smapp.mjs",
);
const SKILL_DIR = path.join(REPO_ROOT, "skills", "silver-and-moon");
const STARTER_APPS_DIR = path.join(REPO_ROOT, "starter-apps");

interface CliResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

async function runValidatorCli(args: string[]): Promise<CliResult> {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [VALIDATOR_PATH, ...args], {
      cwd: REPO_ROOT,
    });
    return { exitCode: 0, stdout, stderr };
  } catch (err) {
    const execErr = err as { code?: number | string; stdout?: string; stderr?: string };
    return {
      exitCode: typeof execErr.code === "number" ? execErr.code : 1,
      stdout: execErr.stdout ?? "",
      stderr: execErr.stderr ?? "",
    };
  }
}

describe("M17 Silver & Moon AI Skill & .smapp Validator Gate", () => {
  it("T80: validate-smapp.mjs CLI succeeds (exit 0) on all 9 bundled starter-apps/*.smapp packages", async () => {
    const starterFiles = fs
      .readdirSync(STARTER_APPS_DIR)
      .filter((f) => f.endsWith(".smapp"))
      .sort()
      .map((f) => path.join(STARTER_APPS_DIR, f));

    expect(starterFiles).toHaveLength(9);

    const res = await runValidatorCli(starterFiles);
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toContain(`contacts@${PLATFORM_VERSION}`);
    expect(res.stdout).toContain(`products@${PLATFORM_VERSION}`);
    expect(res.stdout).toContain(`sales@${PLATFORM_VERSION}`);
    expect(res.stdout).toContain(`crm@${PLATFORM_VERSION}`);
    expect(res.stdout).toContain(`inventory@${PLATFORM_VERSION}`);
    expect(res.stdout).toContain(`manufacturing@${PLATFORM_VERSION}`);
    expect(res.stdout).toContain(`accounting@${PLATFORM_VERSION}`);
    expect(res.stdout).toContain(`pos@${PLATFORM_VERSION}`);
    expect(res.stdout).toContain(`purchase@${PLATFORM_VERSION}`);
    expect(res.stdout).toContain("Topological install order:");
  });

  it("T81: validate-smapp.mjs rejects an invalid .smapp schema with exit 1 and actionable diagnostics", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sm-m17-t81-"));
    try {
      const invalidPath = path.join(tmpDir, "invalid.smapp");
      fs.writeFileSync(
        invalidPath,
        JSON.stringify({
          formatVersion: 1,
          manifest: {
            apiName: "INVALID_NAME",
            label: "",
            version: "not-semver",
          },
          models: [{ apiName: "bad_model", label: "Bad" }],
        }),
        "utf8",
      );

      const res = await runValidatorCli([invalidPath]);
      expect(res.exitCode).toBe(1);
      expect(res.stderr).toContain("FAIL");
      expect(res.stderr).toContain("Schema validation failed");
      expect(res.stderr).toContain("manifest.apiName");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("T82: validate-smapp.mjs rejects embedded scripts with forbidden QuickJS constructs or unresolved lib:<missing> imports", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sm-m17-t82-"));
    try {
      const forbiddenPath = path.join(tmpDir, "forbidden.smapp");
      fs.writeFileSync(
        forbiddenPath,
        JSON.stringify({
          formatVersion: 1,
          manifest: {
            apiName: "bad_script_app",
            label: "Bad Script App",
            version: "1.0.0",
            exportedAt: "2026-12-08T00:00:00.000Z",
          },
          models: [
            {
              apiName: "item",
              label: "Item",
              scope: "company",
              fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
            },
          ],
          scripts: [
            {
              name: "evil_eval",
              label: "Evil Eval",
              trigger: "before_create",
              modelApiName: "item",
              sourceTs: 'const x = eval("1 + 1"); return { name: String(x) };',
            },
            {
              name: "missing_lib_caller",
              label: "Missing Lib Caller",
              trigger: "before_update",
              modelApiName: "item",
              sourceTs: 'import { calc } from "lib:does_not_exist"; return { name: calc() };',
            },
          ],
        }),
        "utf8",
      );

      const res = await runValidatorCli([forbiddenPath]);
      expect(res.exitCode).toBe(1);
      expect(res.stderr).toContain('Script "evil_eval"');
      expect(res.stderr).toContain("Forbidden construct");
      expect(res.stderr).toContain('Script "missing_lib_caller"');
      expect(res.stderr).toContain("lib:does_not_exist");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("T83: Skill package integrity check (SKILL.md frontmatter, reference links, and synthetic v1.5.0 .smapp)", async () => {
    const skillMdPath = path.join(SKILL_DIR, "SKILL.md");
    expect(fs.existsSync(skillMdPath)).toBe(true);
    const skillMd = fs.readFileSync(skillMdPath, "utf8");

    const frontmatterMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(skillMd);
    expect(frontmatterMatch).not.toBeNull();
    const frontmatter = frontmatterMatch?.[1] ?? "";
    expect(frontmatter).toMatch(/^name:\s*silver-and-moon\s*$/m);
    expect(frontmatter).toMatch(/^description:\s*.+/m);

    const expectedRefs = [
      "references/scripting-v2.md",
      "references/smapp-schema.md",
      "references/cookbook-pos-and-erp.md",
    ];
    for (const relRef of expectedRefs) {
      expect(skillMd).toContain(relRef);
      const refPath = path.join(SKILL_DIR, relRef);
      expect(fs.existsSync(refPath)).toBe(true);
      expect(fs.statSync(refPath).size).toBeGreaterThan(200);
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sm-m17-t83-"));
    try {
      const syntheticPath = path.join(tmpDir, "synthetic-v150.smapp");
      fs.writeFileSync(
        syntheticPath,
        JSON.stringify({
          formatVersion: 1,
          manifest: {
            apiName: "pos_suite",
            label: "POS Suite",
            version: "1.5.0",
            exportedAt: "2026-12-08T00:00:00.000Z",
            iconConfig: {
              kind: "preset",
              icon: "ShoppingCart",
              color: "#ffffff",
              bgColor: "#0f172a",
            },
            dependencies: [],
          },
          models: [
            {
              apiName: "pos_tag",
              label: "POS Tag",
              scope: "company",
              fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
            },
            {
              apiName: "pos_order_line",
              label: "POS Order Line",
              scope: "company",
              fields: [
                {
                  apiName: "order",
                  label: "Order",
                  type: "many_to_one",
                  required: true,
                  relation: {
                    targetAppApiName: "pos_suite",
                    targetModelApiName: "pos_order",
                    onDelete: "cascade",
                    kind: "many_to_one",
                  },
                },
                {
                  apiName: "amount",
                  label: "Amount",
                  type: "decimal",
                  required: true,
                  config: { precision: 18, scale: 4, widget: "currency" },
                },
              ],
            },
            {
              apiName: "pos_order",
              label: "POS Order",
              scope: "company",
              fields: [
                { apiName: "order_number", label: "Order #", type: "text", required: true },
                {
                  apiName: "lines",
                  label: "Lines",
                  type: "one_to_many",
                  config: { widget: "table" },
                  relation: {
                    targetAppApiName: "pos_suite",
                    targetModelApiName: "pos_order_line",
                    onDelete: "cascade",
                    kind: "one_to_many",
                    inverseFieldApiName: "order",
                    columns: ["amount"],
                    sumColumns: ["amount"],
                  },
                },
                {
                  apiName: "tags",
                  label: "Tags",
                  type: "many_to_many",
                  config: { widget: "tags" },
                  relation: {
                    targetAppApiName: "pos_suite",
                    targetModelApiName: "pos_tag",
                    onDelete: "cascade",
                    kind: "many_to_many",
                  },
                },
              ],
              settings: {
                displayFieldApiName: "order_number",
                defaultColumnApiNames: ["order_number"],
                softDelete: true,
                formLayout: {
                  headerFields: ["order_number"],
                  sections: [{ id: "main", title: "Details", fields: ["tags"] }],
                  tabs: [{ id: "lines", title: "Lines", fields: ["lines"] }],
                },
              },
            },
          ],
          scripts: [
            {
              name: "pos_math",
              label: "POS Math Library",
              trigger: "library",
              modelApiName: null,
              sourceTs:
                'export function formatTodayPrefix(): string { return "POS-" + date.today(); }',
            },
            {
              name: "pos_order_on_load",
              label: "POS Order On Load",
              trigger: "on_load",
              modelApiName: "pos_order",
              sourceTs:
                'import { formatTodayPrefix } from "lib:pos_math"; ui.setFieldProps("order_number", { readOnly: true }); return { order_number: formatTodayPrefix() };',
            },
          ],
        }),
        "utf8",
      );

      const res = await runValidatorCli([syntheticPath]);
      expect(res.exitCode).toBe(0);
      expect(res.stdout).toContain("pos_suite@1.5.0 (2 scripts)");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
