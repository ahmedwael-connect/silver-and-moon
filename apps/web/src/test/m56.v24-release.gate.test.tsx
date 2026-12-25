import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..", "..", "..");
const DOCS_DIR = path.join(REPO_ROOT, "apps", "docs");
const SKILL_DIR = path.join(REPO_ROOT, "skills", "silver-and-moon");

function listFilesRecursive(dir: string, baseDir = dir): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(full, baseDir));
    } else {
      results.push(path.relative(baseDir, full));
    }
  }
  return results.sort((a, b) => a.localeCompare(b));
}

describe("M56 v2.4.0 Docs Snapshot & AI Skill Sync Gate (V277-V278)", () => {
  it("V277: Docs versions.json equals [2.4.0, 2.3.0, 2.2.0, 2.0.0, 1.5.0], version-2.4.0 snapshot exists with v2.4 pages, and changelog.md documents 2.4.0", () => {
    const versions = JSON.parse(
      fs.readFileSync(path.join(DOCS_DIR, "versions.json"), "utf8"),
    ) as string[];
    expect(versions).toEqual(["2.4.0", "2.3.0", "2.2.0", "2.0.0", "1.5.0"]);

    const v24Dir = path.join(DOCS_DIR, "versioned_docs", "version-2.4.0");
    expect(fs.existsSync(v24Dir)).toBe(true);
    expect(
      fs.existsSync(path.join(DOCS_DIR, "versioned_sidebars", "version-2.4.0-sidebars.json")),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(v24Dir, "platform", "smart-buttons-and-multi-workflows.md")),
    ).toBe(true);
    expect(fs.existsSync(path.join(v24Dir, "platform", "o2m-rollups-and-app-dashboards.md"))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(v24Dir, "platform", "custom-views-owl.md"))).toBe(true);

    const changelog = fs.readFileSync(path.join(v24Dir, "changelog.md"), "utf8");
    expect(changelog).toContain("2.4.0");
    expect(changelog).toContain("M56");
  });

  it("V278: skills/silver-and-moon/SKILL.md documents v2.4.0 features and matches ~/.gemini/config/skills/silver-and-moon/ byte-for-byte", () => {
    const skillMd = fs.readFileSync(path.join(SKILL_DIR, "SKILL.md"), "utf8");
    expect(skillMd).toContain("v2.4.0");
    expect(skillMd).toContain("statButtons");
    expect(skillMd).toContain("showInForm");
    expect(skillMd).toContain("countLines");
    expect(skillMd).toContain("defaultDashboardName");
    expect(skillMd).toContain("customViews");
    expect(skillMd).toContain("window.sm");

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
});
