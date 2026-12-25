import { MAX_CUSTOM_VIEW_SOURCE_BYTES } from "@erp/shared";
import { transform } from "esbuild";
import { CustomViewError } from "./errors.js";

interface EsbuildMessageLike {
  text?: string;
  location?: {
    line?: number;
    column?: number;
  } | null;
}

interface EsbuildErrorLike {
  errors?: EsbuildMessageLike[];
  message?: string;
}

function formatEsbuildError(err: unknown): string {
  const maybeErr = err as EsbuildErrorLike;
  const first = Array.isArray(maybeErr.errors) ? maybeErr.errors[0] : undefined;
  if (first && typeof first.text === "string") {
    const line = first.location?.line;
    const column = first.location?.column;
    if (typeof line === "number" && typeof column === "number") {
      return `TypeScript compile error at line ${line}, column ${column}: ${first.text}`;
    }
    return `TypeScript compile error: ${first.text}`;
  }
  if (typeof maybeErr.message === "string" && maybeErr.message.length > 0) {
    return `TypeScript compile error: ${maybeErr.message}`;
  }
  return "TypeScript compile error";
}

/**
 * Compiles custom view TypeScript / TSX source into a self-contained ES2020 IIFE
 * using esbuild. Plain TS views remain 100% compatible; JSX lowers to
 * `sm.ui.h` / `sm.ui.Fragment`. Syntax errors surface as `400 COMPILE_ERROR`
 * with line/column.
 */
export async function compileCustomViewTs(sourceTs: string): Promise<string> {
  const byteLength = Buffer.byteLength(sourceTs, "utf8");
  if (byteLength > MAX_CUSTOM_VIEW_SOURCE_BYTES) {
    throw new CustomViewError(
      "INVALID_INPUT",
      `Custom view source exceeds maximum size of ${MAX_CUSTOM_VIEW_SOURCE_BYTES} bytes`,
      400,
    );
  }
  if (sourceTs.trim().length === 0) {
    return "";
  }

  try {
    const result = await transform(sourceTs, {
      loader: "tsx",
      jsx: "transform",
      jsxFactory: "sm.ui.h",
      jsxFragment: "sm.ui.Fragment",
      target: "es2020",
      format: "iife",
      sourcemap: false,
      minify: false,
    });
    return result.code;
  } catch (err) {
    throw new CustomViewError("COMPILE_ERROR", formatEsbuildError(err), 400);
  }
}
