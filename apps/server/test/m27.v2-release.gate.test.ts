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
const DOCS_DIR = path.join(REPO_ROOT, "apps", "docs");
const DOCS_BUILD_DIR = path.join(DOCS_DIR, "build");
const SKILL_DIR = path.join(REPO_ROOT, "skills", "silver-and-moon");
const VALIDATOR_PATH = path.join(SKILL_DIR, "scripts", "validate-smapp.mjs");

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

function listFilesRecursive(dir: string, baseDir = dir): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listFilesRecursive(full, baseDir));
    } else {
      files.push(path.relative(baseDir, full));
    }
  }
  return files.sort((a, b) => a.localeCompare(b));
}

describe("M27 v2.0.0 Release, Versioned Docs & AI Skill Sync Gate", () => {
  it("D177: Root and all workspace package.json versions match PLATFORM_VERSION", () => {
    expect(PLATFORM_VERSION).toBe("2.4.0");

    const pkgPaths = [
      "package.json",
      "packages/shared/package.json",
      "apps/server/package.json",
      "apps/web/package.json",
      "apps/docs/package.json",
    ];

    for (const relPath of pkgPaths) {
      const pkgJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8")) as {
        version?: string;
      };
      expect(pkgJson.version, `${relPath} version mismatch`).toBe(PLATFORM_VERSION);
    }
  });

  it("D178: apps/docs has immutable 2.0.0 snapshot, includes 2.4.0, 2.3.0, 2.2.0, 2.0.0 & 1.5.0 in versions.json (lastVersion = 2.4.0), and built routes", () => {
    const versions = JSON.parse(
      fs.readFileSync(path.join(DOCS_DIR, "versions.json"), "utf8"),
    ) as string[];
    expect(versions).toContain("2.4.0");
    expect(versions).toContain("2.3.0");
    expect(versions).toContain("2.2.0");
    expect(versions).toContain("2.0.0");
    expect(versions).toContain("1.5.0");

    const docusaurusConfig = fs.readFileSync(path.join(DOCS_DIR, "docusaurus.config.ts"), "utf8");
    expect(docusaurusConfig).toContain('lastVersion: "2.4.0"');

    const v200Dir = path.join(DOCS_DIR, "versioned_docs", "version-2.0.0");
    expect(fs.existsSync(v200Dir)).toBe(true);
    expect(
      fs.existsSync(path.join(DOCS_DIR, "versioned_sidebars", "version-2.0.0-sidebars.json")),
    ).toBe(true);

    const requiredV200Docs = [
      "intro.md",
      "ai-skill.md",
      "changelog.md",
      "platform/developer-mode-chatter-actions.md",
      "platform/menus-and-app-settings.md",
      "platform/app-gallery-and-db-manager.md",
      "scripting/fluent-orm-v3.md",
      "scripting/version-compatibility.md",
    ];
    for (const relDoc of requiredV200Docs) {
      expect(fs.existsSync(path.join(v200Dir, relDoc)), `Missing ${relDoc} in version-2.0.0`).toBe(
        true,
      );
    }

    expect(
      fs.existsSync(path.join(DOCS_BUILD_DIR, "docs", "scripting", "fluent-orm-v3", "index.html")),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(DOCS_BUILD_DIR, "docs", "1.5.0", "scripting", "overview", "index.html"),
      ),
    ).toBe(true);
  });

  it("D179: AI Skill v2.4.0/v2.3.0/v2.2.0/v2.0.0 integrity & identical sync to ~/.gemini/config/skills/silver-and-moon", () => {
    const skillMd = fs.readFileSync(path.join(SKILL_DIR, "SKILL.md"), "utf8");
    expect(skillMd).toMatch(/v2\.(?:0|2|3|4)\.0/);
    expect(skillMd).toContain("references/scripting-v3-orm.md");
    expect(fs.existsSync(path.join(SKILL_DIR, "references", "scripting-v3-orm.md"))).toBe(true);

    const homeDir = process.env["HOME"];
    if (homeDir) {
      const syncedDir = path.join(homeDir, ".gemini", "config", "skills", "silver-and-moon");
      if (fs.existsSync(syncedDir)) {
        const repoFiles = listFilesRecursive(SKILL_DIR);
        const syncedFiles = listFilesRecursive(syncedDir);
        expect(syncedFiles).toEqual(repoFiles);
        for (const relFile of repoFiles) {
          const left = fs.readFileSync(path.join(SKILL_DIR, relFile), "utf8");
          const right = fs.readFileSync(path.join(syncedDir, relFile), "utf8");
          expect(right, `Synced skill file differs: ${relFile}`).toBe(left);
        }
      }
    }
  });

  it("D180: validate-smapp.mjs validates formatVersion 2 .smapp (env.* + settings.get) and exploded app folders", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sm-m27-d180-"));
    try {
      const baseDir = path.join(tmpDir, "contacts_v2");
      fs.mkdirSync(path.join(baseDir, "scripts"), { recursive: true });
      fs.writeFileSync(
        path.join(baseDir, "manifest.json"),
        JSON.stringify({
          apiName: "contacts_v2",
          label: "Contacts v2",
          version: "2.0.0",
          sdkVersion: "2.0",
          minPlatformVersion: "2.0.0",
          category: "CRM",
          models: [
            {
              apiName: "contact",
              label: "Contact",
              scope: "company",
              fields: [
                { apiName: "name", label: "Name", type: "text", required: true },
                { apiName: "is_active", label: "Active", type: "boolean" },
              ],
            },
          ],
          menus: [
            {
              key: "contacts_root",
              kind: "model",
              label: "Contacts",
              modelApiName: "contact",
              sequence: 10,
            },
          ],
          settingDefinitions: [
            {
              key: "default_country",
              label: "Default Country",
              fieldType: "text",
              defaultValue: "EG",
              sequence: 10,
            },
          ],
          activityTypes: [
            {
              modelApiName: "contact",
              name: "follow_up",
              label: "Follow Up",
              defaultDueDays: 2,
            },
          ],
        }),
        "utf8",
      );
      fs.writeFileSync(
        path.join(baseDir, "scripts", "on_contact_create.ts"),
        [
          "// @trigger before_create",
          "// @model contact",
          'const country = String(settings.get("default_country") ?? "EG");',
          "const count = env.current.contact.where({ is_active: true }).count();",
          "return { name: `${String(ctx.record.name)} (${country} #${count})` };",
        ].join("\n"),
        "utf8",
      );

      const smappV2Path = path.join(tmpDir, "sales_v2.smapp");
      fs.writeFileSync(
        smappV2Path,
        JSON.stringify({
          formatVersion: 2,
          manifest: {
            apiName: "sales_v2",
            label: "Sales v2",
            version: "2.0.0",
            sdkVersion: "2.0",
            minPlatformVersion: "2.0.0",
            exportedAt: "2026-12-14T00:00:00.000Z",
            depends: ["contacts_v2"],
            dependencies: [{ appApiName: "contacts_v2", modelApiNames: ["contact"] }],
          },
          models: [
            {
              apiName: "order",
              label: "Order",
              scope: "company",
              fields: [
                { apiName: "title", label: "Title", type: "text", required: true },
                {
                  apiName: "customer",
                  label: "Customer",
                  type: "many_to_one",
                  relation: {
                    targetAppApiName: "contacts_v2",
                    targetModelApiName: "contact",
                    onDelete: "restrict",
                    domain: { op: "eq", field: "is_active", value: true },
                  },
                },
              ],
            },
          ],
          scripts: [
            {
              name: "archive_order",
              label: "Archive Order",
              trigger: "action",
              modelApiName: "order",
              sdkVersion: "2.0",
              sourceTs:
                'env.current.order.logNote(String(ctx.record.id), "Archived"); ui.toast("Done", "success");',
            },
          ],
          actions: [
            {
              modelApiName: "order",
              scriptName: "archive_order",
              name: "archive_order",
              label: "Archive",
              placement: "form",
              formLocation: "menu",
            },
          ],
        }),
        "utf8",
      );

      const res = await runValidatorCli([baseDir, smappV2Path]);
      expect(res.exitCode, res.stderr).toBe(0);
      expect(res.stdout).toContain("contacts_v2@2.0.0 (1 scripts)");
      expect(res.stdout).toContain("sales_v2@2.0.0 (1 scripts)");
      expect(res.stdout).toContain("Topological install order: contacts_v2 -> sales_v2");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
