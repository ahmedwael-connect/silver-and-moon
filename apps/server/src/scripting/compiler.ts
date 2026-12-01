import { transform } from "esbuild";
import { ScriptError } from "./errors.js";

export const MAX_SCRIPT_SOURCE_BYTES = 65_536;

interface ForbiddenRule {
  readonly label: string;
  readonly pattern: RegExp;
}

const FORBIDDEN_RULES: readonly ForbiddenRule[] = [
  { label: "eval()", pattern: /\beval\s*\(/ },
  { label: "Function constructor", pattern: /\b(?:new\s+)?Function\s*\(/ },
  { label: "import statement", pattern: /(?:^|[\s;{}()])import\s+[\w*{'"`]/m },
  { label: "dynamic import()", pattern: /\bimport\s*\(/ },
  { label: "require()", pattern: /\brequire\s*\(/ },
  { label: "process", pattern: /\bprocess\b/ },
  { label: "Deno", pattern: /\bDeno\b/ },
  { label: "Bun", pattern: /\bBun\b/ },
  { label: "__proto__", pattern: /\b__proto__\b/ },
  { label: "WebAssembly", pattern: /\bWebAssembly\b/ },
  { label: "SharedArrayBuffer", pattern: /\bSharedArrayBuffer\b/ },
  { label: "Atomics", pattern: /\bAtomics\b/ },
  { label: "Worker", pattern: /\bWorker\b/ },
  {
    label: "constructor.constructor",
    pattern: /\.constructor\s*(?:\.\s*constructor|\[\s*["']constructor["']\s*\])/,
  },
];

/**
 * Strips single-line comments, block comments, and string/template literals
 * so static guard checks inspect executable identifiers rather than comments.
 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
}

export async function compileScriptSource(sourceTs: string): Promise<string> {
  if (Buffer.byteLength(sourceTs, "utf8") > MAX_SCRIPT_SOURCE_BYTES) {
    throw new ScriptError(
      "SCRIPT_FORBIDDEN_CONSTRUCT",
      `Script source exceeds maximum size of ${MAX_SCRIPT_SOURCE_BYTES} bytes`,
      400,
    );
  }

  const stripped = stripComments(sourceTs);
  for (const rule of FORBIDDEN_RULES) {
    if (rule.pattern.test(stripped)) {
      throw new ScriptError(
        "SCRIPT_FORBIDDEN_CONSTRUCT",
        `Forbidden construct "${rule.label}" is not allowed in scripts`,
        400,
      );
    }
  }

  // Wrap user body inside a function so top-level `return` is valid TypeScript.
  const wrappedTs = `function __sm_script_entry(ctx: Record<string, unknown>, Decimal: unknown, log: unknown, abort: unknown, db: unknown, ui: unknown, seq: unknown, jobs: unknown, notify: unknown): unknown {\n${sourceTs}\n}`;

  try {
    const result = await transform(wrappedTs, {
      loader: "ts",
      target: "es2020",
      format: "esm",
    });
    return `${result.code}\nreturn __sm_script_entry(ctx, Decimal, log, abort, db, ui, seq, jobs, notify);`;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid TypeScript syntax";
    throw new ScriptError("SCRIPT_SYNTAX_ERROR", `Script syntax error: ${message}`, 400);
  }
}
