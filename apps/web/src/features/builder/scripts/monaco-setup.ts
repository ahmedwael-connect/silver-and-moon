import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import editorWorker from "monaco-editor/editor/editor.worker.js?worker";
import tsWorker from "monaco-editor/language/typescript/ts.worker.js?worker";
import { MONACO_TS_DIAGNOSTICS_OPTIONS } from "./script-editor-helpers";

let initialized = false;
let currentExtraLib: monaco.IDisposable | null = null;

export function ensureMonacoSetup(): typeof monaco {
  if (!initialized) {
    initialized = true;
    const globalScope = self as unknown as {
      MonacoEnvironment?: {
        getWorker: (_moduleId: string, label: string) => Worker;
      };
    };
    globalScope.MonacoEnvironment = {
      getWorker(_moduleId: string, label: string): Worker {
        if (label === "typescript" || label === "javascript") {
          return new tsWorker();
        }
        return new editorWorker();
      },
    };

    loader.config({ monaco });

    monaco.typescript.typescriptDefaults.setDiagnosticsOptions({
      noSemanticValidation: MONACO_TS_DIAGNOSTICS_OPTIONS.noSemanticValidation,
      noSyntaxValidation: MONACO_TS_DIAGNOSTICS_OPTIONS.noSyntaxValidation,
      diagnosticCodesToIgnore: [...MONACO_TS_DIAGNOSTICS_OPTIONS.diagnosticCodesToIgnore],
    });

    monaco.typescript.typescriptDefaults.setCompilerOptions({
      target: monaco.typescript.ScriptTarget.ES2020,
      moduleResolution: monaco.typescript.ModuleResolutionKind.NodeJs,
      allowNonTsExtensions: true,
      strict: true,
      noEmit: true,
    });
  }
  return monaco;
}

export function setScriptCatalogExtraLib(dts: string): () => void {
  const m = ensureMonacoSetup();
  if (currentExtraLib) {
    currentExtraLib.dispose();
    currentExtraLib = null;
  }
  const disposable = m.typescript.typescriptDefaults.addExtraLib(
    dts,
    "ts:filename/silver-moon-sdk.d.ts",
  );
  currentExtraLib = disposable;
  return () => {
    if (currentExtraLib === disposable) {
      disposable.dispose();
      currentExtraLib = null;
    }
  };
}
