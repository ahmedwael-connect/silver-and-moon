import console from "node:console";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const ROOT = process.cwd();

/**
 * Registered scenario ID ranges (see docs/PROJECT_MEMORY.md §4).
 * Add new milestone prefixes/ranges here when a milestone brief is created.
 */
const SCENARIO_RANGES = [
  { prefix: "S", start: 1, end: 40 },
  { prefix: "D", start: 1, end: 120 },
  { prefix: "A", start: 1, end: 30 },
  { prefix: "C", start: 1, end: 48 },
  { prefix: "H", start: 1, end: 5 },
  { prefix: "K", start: 1, end: 11 },
  { prefix: "W", start: 1, end: 10 },
  { prefix: "E", start: 1, end: 13 },
  { prefix: "X", start: 1, end: 3 },
  { prefix: "V", start: 1, end: 150 },
  { prefix: "I", start: 1, end: 8 },
  { prefix: "L", start: 1, end: 21 },
  { prefix: "R", start: 1, end: 6 },
  { prefix: "F", start: 1, end: 25 },
  { prefix: "B", start: 1, end: 54 },
  { prefix: "G", start: 1, end: 20 },
  { prefix: "P", start: 1, end: 7 },
  { prefix: "N", start: 1, end: 4 },
  { prefix: "J", start: 1, end: 18 },
  { prefix: "Y", start: 1, end: 8 },
  { prefix: "Q", start: 1, end: 10 },
  { prefix: "U", start: 1, end: 20 },
  { prefix: "Z", start: 1, end: 28 },
  { prefix: "O", start: 1, end: 17 },
  { prefix: "T", start: 1, end: 83 },
  { prefix: "M", start: 1, end: 112 },
];

const IGNORE_DIRS = new Set([
  "node_modules",
  "dist",
  ".docusaurus",
  "build",
  ".git",
  "test-results",
  "playwright-report",
]);

const walk = (dir, predicate, results = []) => {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, predicate, results);
    } else if (predicate(full)) {
      results.push(full);
    }
  }
  return results;
};

const rel = (filePath) => path.relative(ROOT, filePath);

const tsFiles = [
  ...walk(path.join(ROOT, "apps"), (f) => f.endsWith(".ts") || f.endsWith(".tsx")),
  ...walk(path.join(ROOT, "packages"), (f) => f.endsWith(".ts") || f.endsWith(".tsx")),
];

const fileContents = new Map(tsFiles.map((f) => [f, fs.readFileSync(f, "utf8")]));

const failures = [];

// 1. Every registered scenario ID exists as a named test.
const allTestNamesContent = tsFiles
  .filter(
    (f) =>
      f.includes("/test/") || f.includes("/e2e/") || f.includes(".test.") || f.includes(".spec."),
  )
  .map((f) => fileContents.get(f) ?? "")
  .join("\n");

const missingScenarios = [];
let totalRegisteredScenarios = 0;
for (const { prefix, start, end } of SCENARIO_RANGES) {
  for (let i = start; i <= end; i += 1) {
    totalRegisteredScenarios += 1;
    const id = `${prefix}${String(i).padStart(2, "0")}`;
    const re = new RegExp(`\\b(?:it|test)\\(\\s*["'\`]${id}(?:[:\\s]|\\b)`);
    if (!re.test(allTestNamesContent)) {
      missingScenarios.push(id);
    }
  }
}
if (missingScenarios.length > 0) {
  failures.push(`Missing named tests for scenario IDs: ${missingScenarios.join(", ")}`);
}

// 2. No skipped, focused, or todo tests.
const skippedRegex = /\b(it|test|describe)\.(skip|only|todo|fixme)\b/;
for (const [file, content] of fileContents) {
  const lines = content.split("\n");
  lines.forEach((line, idx) => {
    if (skippedRegex.test(line)) {
      failures.push(`Skipped/focused test at ${rel(file)}:${idx + 1}: ${line.trim()}`);
    }
  });
}

// 3. No `any` or `eslint-disable`.
const forbiddenRegex = /:\s*any\b|\bas\s+any\b|eslint-disable/;
for (const [file, content] of fileContents) {
  const lines = content.split("\n");
  lines.forEach((line, idx) => {
    if (forbiddenRegex.test(line)) {
      failures.push(`Forbidden construct at ${rel(file)}:${idx + 1}: ${line.trim()}`);
    }
  });
}

// 4. fetch() confined to apps/web/src/lib/api (excluding tests).
const webSrcDir = path.join(ROOT, "apps/web/src");
for (const [file, content] of fileContents) {
  if (!file.startsWith(webSrcDir)) continue;
  const r = rel(file);
  if (r.includes("lib/api") || r.includes(".test.") || r.includes("/test/")) continue;
  const lines = content.split("\n");
  lines.forEach((line, idx) => {
    if (/\bfetch\(/.test(line)) {
      failures.push(`Unconfined fetch() at ${r}:${idx + 1}: ${line.trim()}`);
    }
  });
}

// 5. Physical names must never appear hardcoded in apps/web/src.
const physicalRegex = /\b[amf]_[0-9a-f]{16}\b/;
for (const [file, content] of fileContents) {
  if (!file.startsWith(webSrcDir)) continue;
  const lines = content.split("\n");
  lines.forEach((line, idx) => {
    if (physicalRegex.test(line)) {
      failures.push(`Physical identifier in web src at ${rel(file)}:${idx + 1}: ${line.trim()}`);
    }
  });
}

// 6. Physical CSS utility guard: no ml-/mr-/pl-/pr-/left-/right-/text-left/text-right/border-l/border-r in apps/web/src (excluding tests).
const physicalCssRegex = /\b(?:ml|mr|pl|pr|left|right|text-left|text-right|border-l|border-r)-/;
for (const [file, content] of fileContents) {
  if (!file.startsWith(webSrcDir)) continue;
  const r = rel(file);
  if (r.includes(".test.") || r.includes("/test/")) continue;
  const lines = content.split("\n");
  lines.forEach((line, idx) => {
    if (physicalCssRegex.test(line)) {
      failures.push(`Physical CSS utility at ${r}:${idx + 1}: ${line.trim()}`);
    }
  });
}

// 7. Inventory raw SQL surfaces in apps/server/src for visibility.
const serverSrcDir = path.join(ROOT, "apps/server/src");
const rawSqlSites = [];
for (const [file, content] of fileContents) {
  if (!file.startsWith(serverSrcDir)) continue;
  const lines = content.split("\n");
  lines.forEach((line, idx) => {
    if (/\b(?:sql|CompiledQuery)\.raw\b/.test(line)) {
      rawSqlSites.push(`${rel(file)}:${idx + 1}: ${line.trim()}`);
    }
  });
}

// 7. Static test count summary.
const countTestsIn = (dir) => {
  const files = walk(dir, (f) => f.endsWith(".ts") || f.endsWith(".tsx"));
  let count = 0;
  for (const f of files) {
    const content = fileContents.get(f) ?? fs.readFileSync(f, "utf8");
    const matches = content.match(/^\s*(?:it|test)(?:\.each)?\(/gm);
    if (matches) count += matches.length;
  }
  return count;
};

const staticCounts = {
  server: countTestsIn(path.join(ROOT, "apps/server/test")),
  shared: countTestsIn(path.join(ROOT, "packages/shared")),
  webUnit: countTestsIn(path.join(ROOT, "apps/web/src")),
  webE2e: countTestsIn(path.join(ROOT, "apps/web/e2e")),
};

console.log("=== Silver & Moon Mechanical Gate Audit ===");
console.log(
  `Registered scenario IDs verified: ${totalRegisteredScenarios - missingScenarios.length}/${totalRegisteredScenarios}`,
);
console.log(
  `Static test call counts: server=${staticCounts.server}, shared=${staticCounts.shared}, web-unit=${staticCounts.webUnit}, web-e2e=${staticCounts.webE2e}`,
);
console.log(`Raw SQL sites in apps/server/src (${rawSqlSites.length}):`);
for (const site of rawSqlSites) {
  console.log(`  - ${site}`);
}

if (failures.length > 0) {
  console.error("\nMechanical gate audit FAILED:");
  for (const f of failures) {
    console.error(`  [FAIL] ${f}`);
  }
  process.exit(1);
}

console.log("\nMechanical gate audit PASSED (0 violations).");
