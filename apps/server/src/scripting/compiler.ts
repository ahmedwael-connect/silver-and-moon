import type { ScriptTrigger } from "@erp/shared";
import { build, type Plugin, transform } from "esbuild";
import { ScriptError } from "./errors.js";

export const MAX_SCRIPT_SOURCE_BYTES = 65_536;
export const MAX_LIBRARY_IMPORT_DEPTH = 5;

export interface LibraryScriptSource {
  name: string;
  sourceTs: string;
}

export type LibraryResolver = (name: string) => Promise<LibraryScriptSource | null>;

export interface CompileScriptOptions {
  trigger?: ScriptTrigger;
  selfLibraryName?: string;
  resolveLibrary?: LibraryResolver;
}

interface ForbiddenRule {
  readonly label: string;
  readonly pattern: RegExp;
}

const FORBIDDEN_RULES: readonly ForbiddenRule[] = [
  { label: "eval()", pattern: /\beval\s*\(/ },
  { label: "Function constructor", pattern: /\b(?:new\s+)?Function\s*\(/ },
  { label: "import statement", pattern: /(?:^|[\s;{}()])import\s+[\w*{'"`]/m },
  { label: "dynamic import()", pattern: /\bimport\s*\(/ },
  { label: "require()", pattern: /(?<!\.)\brequire\s*\(/ },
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

const LIB_IMPORT_STATEMENT_RE =
  /^[ \t]*import\s+(?!type\b)(?:[\w*{}\s,]+?)\s+from\s+["']lib:([a-z][a-z0-9_]*)["']\s*;?/gm;

/**
 * Strips single-line and block comments so static guard checks inspect
 * executable identifiers rather than comments.
 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
}

function assertValidSourceAndGuards(sourceTs: string): string[] {
  if (Buffer.byteLength(sourceTs, "utf8") > MAX_SCRIPT_SOURCE_BYTES) {
    throw new ScriptError(
      "SCRIPT_FORBIDDEN_CONSTRUCT",
      `Script source exceeds maximum size of ${MAX_SCRIPT_SOURCE_BYTES} bytes`,
      400,
    );
  }

  const stripped = stripComments(sourceTs);
  const libNames: string[] = [];
  const strippedWithoutLibImports = stripped.replace(
    LIB_IMPORT_STATEMENT_RE,
    (_match, libName: string) => {
      libNames.push(libName);
      return "";
    },
  );

  for (const rule of FORBIDDEN_RULES) {
    if (rule.pattern.test(strippedWithoutLibImports)) {
      throw new ScriptError(
        "SCRIPT_FORBIDDEN_CONSTRUCT",
        `Forbidden construct "${rule.label}" is not allowed in scripts`,
        400,
      );
    }
  }

  return Array.from(new Set(libNames));
}

async function resolveLibraryGraph(
  directLibNames: readonly string[],
  resolveLibrary: LibraryResolver | undefined,
  selfLibraryName?: string,
): Promise<Map<string, string>> {
  const resolved = new Map<string, string>();
  const initialStack = selfLibraryName ? [selfLibraryName] : [];

  async function visit(libName: string, stack: string[], depth: number): Promise<void> {
    if (depth > MAX_LIBRARY_IMPORT_DEPTH) {
      throw new ScriptError(
        "SCRIPT_FORBIDDEN_CONSTRUCT",
        `Library import depth exceeds maximum of ${MAX_LIBRARY_IMPORT_DEPTH} (${stack.join(" -> ")} -> ${libName})`,
        400,
      );
    }
    if (stack.includes(libName)) {
      throw new ScriptError(
        "SCRIPT_FORBIDDEN_CONSTRUCT",
        `Circular library import detected: ${[...stack, libName].join(" -> ")}`,
        400,
      );
    }
    if (resolved.has(libName)) {
      return;
    }
    const lib = resolveLibrary ? await resolveLibrary(libName) : null;
    if (!lib) {
      throw new ScriptError(
        "SCRIPT_NOT_FOUND",
        `Library script "lib:${libName}" not found in this app`,
        400,
      );
    }

    const nestedLibs = assertValidSourceAndGuards(lib.sourceTs);
    const nextStack = [...stack, libName];
    for (const nested of nestedLibs) {
      await visit(nested, nextStack, depth + 1);
    }
    resolved.set(libName, lib.sourceTs);
  }

  for (const libName of directLibNames) {
    await visit(libName, initialStack, 1);
  }

  return resolved;
}

function hoistLibImports(sourceTs: string): { hoistedImports: string[]; bodyTs: string } {
  const hoistedImports: string[] = [];
  const bodyTs = sourceTs.replace(LIB_IMPORT_STATEMENT_RE, (fullMatch) => {
    hoistedImports.push(fullMatch.trim());
    return "";
  });
  return { hoistedImports, bodyTs };
}

export async function compileScriptSource(
  sourceTs: string,
  options: CompileScriptOptions = {},
): Promise<string> {
  const directLibNames = assertValidSourceAndGuards(sourceTs);

  if (directLibNames.length > 0 || options.trigger === "library") {
    const resolvedLibs = await resolveLibraryGraph(
      directLibNames,
      options.resolveLibrary,
      options.trigger === "library" ? options.selfLibraryName : undefined,
    );

    if (options.trigger === "library") {
      try {
        const result = await transform(sourceTs, {
          loader: "ts",
          target: "es2020",
          format: "esm",
        });
        return result.code;
      } catch (err) {
        const message = err instanceof Error ? err.message : "Invalid TypeScript syntax";
        throw new ScriptError("SCRIPT_SYNTAX_ERROR", `Script syntax error: ${message}`, 400);
      }
    }

    const { hoistedImports, bodyTs } = hoistLibImports(sourceTs);
    const entryTs = `${hoistedImports.join("\n")}\nexport function __sm_script_entry(ctx: Record<string, unknown>, Decimal: unknown, log: unknown, abort: unknown, db: unknown, ui: unknown, seq: unknown, jobs: unknown, notify: unknown, date: unknown, secrets: unknown, http: unknown, settings: unknown, env: unknown): unknown {\n${bodyTs}\n}`;

    const libPlugin: Plugin = {
      name: "sm-app-library",
      setup(pluginBuild) {
        pluginBuild.onResolve({ filter: /.*/ }, (args) => {
          if (args.path.startsWith("lib:")) {
            const libName = args.path.slice(4);
            if (!resolvedLibs.has(libName)) {
              return {
                errors: [{ text: `Library script "${args.path}" not found in this app` }],
              };
            }
            return { path: libName, namespace: "sm-lib" };
          }
          return {
            errors: [
              {
                text: `Forbidden import "${args.path}": only same-app "lib:<name>" imports are allowed`,
              },
            ],
          };
        });

        pluginBuild.onLoad({ filter: /.*/, namespace: "sm-lib" }, (args) => {
          const contents = resolvedLibs.get(args.path);
          if (contents === undefined) {
            return { errors: [{ text: `Library script "lib:${args.path}" not found` }] };
          }
          return { contents, loader: "ts" };
        });
      },
    };

    try {
      const built = await build({
        stdin: {
          contents: entryTs,
          loader: "ts",
          resolveDir: "/",
        },
        bundle: true,
        write: false,
        format: "iife",
        globalName: "__sm_bundle",
        target: "es2020",
        plugins: [libPlugin],
      });

      const output = built.outputFiles[0]?.text ?? "";
      return `${output}\nreturn __sm_bundle.__sm_script_entry(ctx, Decimal, log, abort, db, ui, seq, jobs, notify, date, secrets, http, settings, env);`;
    } catch (err) {
      if (err instanceof ScriptError) {
        throw err;
      }
      const message = err instanceof Error ? err.message : "Invalid TypeScript syntax";
      throw new ScriptError("SCRIPT_SYNTAX_ERROR", `Script syntax error: ${message}`, 400);
    }
  }

  // Wrap user body inside a function so top-level `return` is valid TypeScript.
  const wrappedTs = `function __sm_script_entry(ctx: Record<string, unknown>, Decimal: unknown, log: unknown, abort: unknown, db: unknown, ui: unknown, seq: unknown, jobs: unknown, notify: unknown, date: unknown, secrets: unknown, http: unknown, settings: unknown, env: unknown): unknown {\n${sourceTs}\n}`;

  try {
    const result = await transform(wrappedTs, {
      loader: "ts",
      target: "es2020",
      format: "esm",
    });
    return `${result.code}\nreturn __sm_script_entry(ctx, Decimal, log, abort, db, ui, seq, jobs, notify, date, secrets, http, settings, env);`;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid TypeScript syntax";
    throw new ScriptError("SCRIPT_SYNTAX_ERROR", `Script syntax error: ${message}`, 400);
  }
}
