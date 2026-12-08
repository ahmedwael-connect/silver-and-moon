import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, "../../..");
const DOCS_DIR = path.join(REPO_ROOT, "apps", "docs");
const DOCS_BUILD_DIR = path.join(DOCS_DIR, "build");
const VALIDATOR_PATH = path.join(
  REPO_ROOT,
  "skills",
  "silver-and-moon",
  "scripts",
  "validate-smapp.mjs",
);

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

describe("M19 Versioned Documentation Website (Docusaurus 3) Gate", () => {
  it("O15: apps/docs/versions.json includes 1.5.0, version-1.5.0 has all 6 sections, and docs/decisions.md records Docusaurus 3 ADR", () => {
    const versionsPath = path.join(DOCS_DIR, "versions.json");
    expect(fs.existsSync(versionsPath)).toBe(true);

    const versions = JSON.parse(fs.readFileSync(versionsPath, "utf8")) as string[];
    expect(versions).toContain("1.5.0");

    const v150Dir = path.join(DOCS_DIR, "versioned_docs", "version-1.5.0");
    expect(fs.existsSync(v150Dir)).toBe(true);

    const requiredDocs = [
      "intro.md",
      "getting-started/local-setup.md",
      "getting-started/docker-deploy.md",
      "getting-started/architecture.md",
      "platform/multi-company-security.md",
      "platform/models-and-relations.md",
      "platform/form-layouts-and-widgets.md",
      "platform/launcher-and-views.md",
      "platform/workflows-and-wizards.md",
      "platform/dashboards-print-integrations.md",
      "scripting/overview.md",
      "scripting/triggers-and-context.md",
      "scripting/database-decimal-date.md",
      "scripting/dynamic-ui-and-libraries.md",
      "scripting/secrets-and-http.md",
      "scripting/recipes.md",
      "smapp/anatomy.md",
      "smapp/coding-and-validating.md",
      "smapp/signing-and-uploading.md",
      "smapp/electronics-showcase.md",
      "ai-skill.md",
      "changelog.md",
    ];

    for (const relDoc of requiredDocs) {
      expect(fs.existsSync(path.join(v150Dir, relDoc)), `Missing ${relDoc} in version-1.5.0`).toBe(
        true,
      );
    }

    const decisionsContent = fs.readFileSync(path.join(REPO_ROOT, "docs", "decisions.md"), "utf8");
    expect(decisionsContent).toContain("M19");
    expect(decisionsContent).toContain("Docusaurus 3");
    expect(decisionsContent).toContain("apps/docs/package.json");
  });

  it("O16: apps/docs/build/ contains index.html, 1.5.0 default docs, next docs, Scripting v2 & .smapp pages, and local search index", () => {
    expect(fs.existsSync(path.join(DOCS_BUILD_DIR, "index.html"))).toBe(true);

    // Default (1.5.0 Latest) routes
    expect(fs.existsSync(path.join(DOCS_BUILD_DIR, "docs", "intro", "index.html"))).toBe(true);
    expect(
      fs.existsSync(path.join(DOCS_BUILD_DIR, "docs", "scripting", "overview", "index.html")),
    ).toBe(true);
    expect(fs.existsSync(path.join(DOCS_BUILD_DIR, "docs", "smapp", "anatomy", "index.html"))).toBe(
      true,
    );
    expect(
      fs.existsSync(
        path.join(DOCS_BUILD_DIR, "docs", "smapp", "electronics-showcase", "index.html"),
      ),
    ).toBe(true);

    // Next (unreleased) routes
    expect(fs.existsSync(path.join(DOCS_BUILD_DIR, "docs", "next", "intro", "index.html"))).toBe(
      true,
    );
    expect(
      fs.existsSync(
        path.join(DOCS_BUILD_DIR, "docs", "next", "scripting", "overview", "index.html"),
      ),
    ).toBe(true);

    // Generated local search index (hashed: true -> search-index-*.json)
    const buildFiles = fs.readdirSync(DOCS_BUILD_DIR);
    const hasSearchIndex = buildFiles.some(
      (f) => f.startsWith("search-index") && f.endsWith(".json"),
    );
    expect(hasSearchIndex).toBe(true);
  });

  it("O17: validateSmappFiles passes on all bundled starter-apps/*.smapp and showcase/electronics-store/*.smapp packages", async () => {
    const starterDir = path.join(REPO_ROOT, "starter-apps");
    const showcaseDir = path.join(REPO_ROOT, "showcase", "electronics-store");

    const starterFiles = fs
      .readdirSync(starterDir)
      .filter((f) => f.endsWith(".smapp"))
      .sort()
      .map((f) => path.join(starterDir, f));

    const showcaseFiles = fs
      .readdirSync(showcaseDir)
      .filter((f) => f.endsWith(".smapp"))
      .sort()
      .map((f) => path.join(showcaseDir, f));

    expect(starterFiles.length).toBeGreaterThanOrEqual(4);
    expect(showcaseFiles.length).toBeGreaterThanOrEqual(4);

    const starterRes = await runValidatorCli(starterFiles);
    expect(starterRes.exitCode, starterRes.stderr).toBe(0);

    const showcaseRes = await runValidatorCli(showcaseFiles);
    expect(showcaseRes.exitCode, showcaseRes.stderr).toBe(0);
  });
});
