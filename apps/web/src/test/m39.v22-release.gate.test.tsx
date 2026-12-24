import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..", "..", "..");
const DOCS_DIR = path.join(REPO_ROOT, "apps", "docs");
const SKILL_DIR = path.join(REPO_ROOT, "skills", "silver-and-moon");

describe("M39 v2.2.0 Docs Snapshot & AI Skill Sync Gate (V219-V220)", () => {
  it("V219: Docs versions.json includes 2.2.0, 2.0.0, 1.5.0 and version-2.2.0 snapshot exists with v2.2 pages", () => {
    const versions = JSON.parse(
      fs.readFileSync(path.join(DOCS_DIR, "versions.json"), "utf8"),
    ) as string[];
    expect(versions).toContain("2.2.0");
    expect(versions).toContain("2.0.0");
    expect(versions).toContain("1.5.0");

    const v22Dir = path.join(DOCS_DIR, "versioned_docs", "version-2.2.0");
    expect(fs.existsSync(v22Dir)).toBe(true);
    expect(
      fs.existsSync(path.join(DOCS_DIR, "versioned_sidebars", "version-2.2.0-sidebars.json")),
    ).toBe(true);
    expect(fs.existsSync(path.join(v22Dir, "platform", "lunar-workbench-v22.md"))).toBe(true);

    const changelog = fs.readFileSync(path.join(v22Dir, "changelog.md"), "utf8");
    expect(changelog).toContain("2.2.0");
    expect(changelog).toContain("M39");
  });

  it("V220: skills/silver-and-moon/SKILL.md & references document v2.2 features (displayTemplate, savedViews, image/file, statButtons, xlsx)", () => {
    const skillMd = fs.readFileSync(path.join(SKILL_DIR, "SKILL.md"), "utf8");
    const schemaRef = fs.readFileSync(
      path.join(SKILL_DIR, "references", "smapp-schema.md"),
      "utf8",
    );
    const combined = `${skillMd}\n${schemaRef}`;

    expect(skillMd).toMatch(/v2\.(?:2|3)\.0/);
    expect(combined).toContain("displayTemplate");
    expect(combined).toContain("savedViews");
    expect(combined).toContain("image");
    expect(combined).toContain("file");
    expect(combined).toContain("statButtons");
    expect(combined).toContain("xlsx");
  });
});
