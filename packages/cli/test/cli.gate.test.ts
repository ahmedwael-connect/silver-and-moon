import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PackagePlanResponse, SmappPackage } from "@erp/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runBuild } from "../src/commands/build.js";
import { runDiff } from "../src/commands/diff.js";
import { runInit } from "../src/commands/init.js";
import { runPull } from "../src/commands/pull.js";

describe("@silvermoon/cli", () => {
  let workDir: string;

  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), "sm-cli-test-"));
  });

  afterEach(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  it("scaffolds a new app with runInit and rejects path traversal names", () => {
    expect(() => runInit({ appName: "../evil", parentDir: workDir })).toThrow(/Invalid app name/);
    expect(() => runInit({ appName: "bad/name", parentDir: workDir })).toThrow(/Invalid app name/);

    const appDir = runInit({ appName: "fleet_ops", parentDir: workDir });
    expect(existsSync(join(appDir, "app.ts"))).toBe(true);
    expect(existsSync(join(appDir, "models", "item.ts"))).toBe(true);
    expect(existsSync(join(appDir, "package.json"))).toBe(true);
    expect(existsSync(join(appDir, "tsconfig.json"))).toBe(true);
  });

  it("builds a scaffolded app into a canonical .smapp package", async () => {
    const appDir = runInit({ appName: "fleet_ops", parentDir: workDir });
    const outFile = join(workDir, "fleet_ops.smapp");
    const result = await runBuild({ appDir, outFile });

    expect(result.outPath).toBe(outFile);
    expect(result.bytes).toBeGreaterThan(0);
    const parsed = JSON.parse(readFileSync(outFile, "utf8")) as SmappPackage;
    expect(parsed.manifest.apiName).toBe("fleet_ops");
    expect(parsed.models[0]?.apiName).toBe("item");
    expect(parsed.sequences[0]?.name).toBe("item_code_seq");
  });

  it("calls POST /meta/packages/plan on runDiff and formats summary", async () => {
    const appDir = runInit({ appName: "fleet_ops", parentDir: workDir });
    const mockPlan: PackagePlanResponse = {
      mode: "install",
      appApiName: "fleet_ops",
      appLabel: "Fleet Ops",
      incomingVersion: "1.0.0",
      currentVersion: null,
      versionComparison: null,
      checksumSha256: "abc123",
      blockers: [],
      warnings: [],
      modelPlans: [
        {
          modelApiName: "item",
          action: "create",
          newFieldCount: 3,
          existingFieldCount: 0,
          highestClass: "safe",
          stepCount: 1,
          steps: [{ op: "create_table", class: "safe", description: "Create table" }],
          warnings: [],
        },
      ],
      modelExtensions: [
        {
          targetAppApiName: "contacts",
          targetModelApiName: "partner",
          newFieldCount: 1,
          existingFieldCount: 0,
          newFieldApiNames: ["fleet_code"],
          scriptCount: 0,
          actionCount: 0,
          formLayoutPatchCount: 1,
          viewDecorationCount: 0,
          statButtonCount: 0,
        },
      ],
      itemCounts: {
        models: 1,
        sequences: 1,
        workflows: 0,
        rules: 0,
        scripts: 0,
        actions: 0,
        wizards: 0,
        printTemplates: 0,
        dashboards: 0,
        schedules: 0,
        permissions: 0,
      },
      hasPermissions: false,
    };

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify(mockPlan), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const diff = await runDiff({
      appDir,
      url: "https://erp.example.com/",
      token: "test-token",
      fetchFn: fetchMock,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0] ?? [];
    expect(calledUrl).toBe("https://erp.example.com/meta/packages/plan");
    expect(calledInit?.method).toBe("POST");
    expect(diff.summary).toContain("App: fleet_ops (Fleet Ops)");
    expect(diff.summary).toContain("contacts.partner: +1 fields");
    expect(diff.summary).toContain("Blockers: none");
  });

  it("round-trips a local .smapp file through runPull and runBuild", async () => {
    const appDir = runInit({ appName: "fleet_ops", parentDir: workDir });
    const builtPath = join(workDir, "fleet_ops.smapp");
    const firstBuild = await runBuild({ appDir, outFile: builtPath });

    const pulledDir = join(workDir, "pulled");
    const pullResult = await runPull({ source: builtPath, outDir: pulledDir });
    expect(pullResult.filesWritten).toContain("app.ts");
    expect(pullResult.filesWritten).toContain("models/item.ts");

    const rebuiltPath = join(workDir, "rebuilt.smapp");
    const secondBuild = await runBuild({ appDir: pulledDir, outFile: rebuiltPath });
    expect(secondBuild.pkg.manifest.apiName).toBe(firstBuild.pkg.manifest.apiName);
    expect(secondBuild.pkg.models).toEqual(firstBuild.pkg.models);
    expect(secondBuild.pkg.sequences).toEqual(firstBuild.pkg.sequences);
  });

  it("refuses to write through symlinks escaping outDir in runPull", async () => {
    const appDir = runInit({ appName: "fleet_ops", parentDir: workDir });
    const builtPath = join(workDir, "fleet_ops.smapp");
    await runBuild({ appDir, outFile: builtPath });

    const outsideDir = join(workDir, "outside");
    mkdirSync(outsideDir, { recursive: true });
    const outsideFile = join(outsideDir, "sentinel.txt");
    writeFileSync(outsideFile, "untouched", "utf8");

    // 1. Symlinked outDir itself
    const symlinkOutDir = join(workDir, "symlink-out");
    symlinkSync(outsideDir, symlinkOutDir);
    await expect(runPull({ source: builtPath, outDir: symlinkOutDir })).rejects.toThrow(
      /Path traversal detected/,
    );

    // 2. Symlinked intermediate directory (outDir/models -> outsideDir)
    const dirWithSymSubdir = join(workDir, "sym-subdir");
    mkdirSync(dirWithSymSubdir, { recursive: true });
    symlinkSync(outsideDir, join(dirWithSymSubdir, "models"));
    await expect(runPull({ source: builtPath, outDir: dirWithSymSubdir })).rejects.toThrow(
      /Path traversal detected/,
    );
    expect(existsSync(join(outsideDir, "item.ts"))).toBe(false);

    // 3. Symlinked target file (outDir/app.ts -> outside/sentinel.txt)
    const dirWithSymFile = join(workDir, "sym-file");
    mkdirSync(dirWithSymFile, { recursive: true });
    symlinkSync(outsideFile, join(dirWithSymFile, "app.ts"));
    await expect(runPull({ source: builtPath, outDir: dirWithSymFile })).rejects.toThrow(
      /Path traversal detected/,
    );
    expect(readFileSync(outsideFile, "utf8")).toBe("untouched");
  });
});
