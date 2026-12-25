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

describe("M49 v2.3.0 Docs Snapshot & AI Skill Sync Gate (V251-V252)", () => {
  it("V251: Docs versions.json includes 2.3.0, version-2.3.0 snapshot exists with v2.3 pages, and changelog.md documents 2.3.0", () => {
    const versions = JSON.parse(
      fs.readFileSync(path.join(DOCS_DIR, "versions.json"), "utf8"),
    ) as string[];
    expect(versions).toContain("2.3.0");
    expect(versions).toContain("2.2.0");
    expect(versions).toContain("2.0.0");
    expect(versions).toContain("1.5.0");

    const v23Dir = path.join(DOCS_DIR, "versioned_docs", "version-2.3.0");
    expect(fs.existsSync(v23Dir)).toBe(true);
    expect(
      fs.existsSync(path.join(DOCS_DIR, "versioned_sidebars", "version-2.3.0-sidebars.json")),
    ).toBe(true);
    expect(fs.existsSync(path.join(v23Dir, "platform", "builder-studio-v23.md"))).toBe(true);
    expect(fs.existsSync(path.join(v23Dir, "platform", "formulas-and-ui-conditions.md"))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(v23Dir, "scripting", "lunarscript-v4.md"))).toBe(true);

    const changelog = fs.readFileSync(path.join(v23Dir, "changelog.md"), "utf8");
    expect(changelog).toContain("2.3.0");
    expect(changelog).toContain("M49");
  });

  it("V252: skills/silver-and-moon/SKILL.md & references document v2.3.0 features and match ~/.gemini/config/skills/silver-and-moon/", () => {
    const skillMd = fs.readFileSync(path.join(SKILL_DIR, "SKILL.md"), "utf8");
    expect(skillMd).toContain("v2.3.0");
    expect(skillMd).toContain("config.formula");
    expect(skillMd).toContain("config.uiConditions");
    expect(skillMd).toContain("O2M Wizard");
    expect(skillMd).toContain("Split-Screen Builder Studio");
    expect(skillMd).toContain("ER Diagram");
    expect(skillMd).toContain("LunarScript v4");
    expect(skillMd).toContain("pdf.render");
    expect(skillMd).toContain("excel.export");
    expect(skillMd).toContain("Script Studio");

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
