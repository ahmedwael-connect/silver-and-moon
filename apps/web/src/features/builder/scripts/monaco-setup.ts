import type { ModelWithFieldsDto } from "@erp/shared";
import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import editorWorker from "monaco-editor/editor/editor.worker.js?worker";
import tsWorker from "monaco-editor/language/typescript/ts.worker.js?worker";
import { MONACO_TS_DIAGNOSTICS_OPTIONS } from "./script-editor-helpers";

let initialized = false;
let currentExtraLib: monaco.IDisposable | null = null;
let currentCompletionProvider: monaco.IDisposable | null = null;

const LUNARSCRIPT_GLOBALS_DTS = `
declare const ctx: {
  record: Record<string, unknown>;
  previous?: Record<string, unknown> | null;
  user: { id: string; email?: string; roles: string[] };
  companyId?: string | null;
  app?: string;
  model?: string;
  field?: string;
  action?: string;
  values?: Record<string, unknown>;
};

declare const db: {
  find: (target: string, where?: Record<string, unknown>) => Promise<Record<string, unknown>[]>;
  get: (target: string, id: string) => Promise<Record<string, unknown> | null>;
  create: (target: string, data: Record<string, unknown>) => Promise<Record<string, unknown>>;
  update: (target: string, id: string, data: Record<string, unknown>) => Promise<Record<string, unknown>>;
  delete: (target: string, id: string) => Promise<void>;
  count: (target: string, where?: Record<string, unknown>) => Promise<number>;
};

declare const ui: {
  hide: (field: string) => typeof ui;
  show: (field: string) => typeof ui;
  readonly: (field: string, value?: boolean) => typeof ui;
  require: (field: string, value?: boolean) => typeof ui;
  setValue: (field: string, value: unknown) => typeof ui;
  toast: (message: string, variant?: "info" | "success" | "warning" | "error") => typeof ui;
};

declare const env: {
  [key: string]: unknown;
};

declare function abort(code: string, message: string): never;
declare function abort(message: string): never;

declare class Decimal {
  constructor(value: string | number | Decimal);
  plus(other: string | number | Decimal): Decimal;
  minus(other: string | number | Decimal): Decimal;
  times(other: string | number | Decimal): Decimal;
  div(other: string | number | Decimal): Decimal;
  toFixed(dp?: number): string;
  toNumber(): number;
  toString(): string;
}

declare const log: {
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
};
`;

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

    monaco.typescript.typescriptDefaults.addExtraLib(
      LUNARSCRIPT_GLOBALS_DTS,
      "ts:filename/lunarscript-globals.d.ts",
    );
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

export function registerLunarScriptCompletions(modelDetail?: ModelWithFieldsDto): () => void {
  const m = ensureMonacoSetup();
  if (currentCompletionProvider) {
    currentCompletionProvider.dispose();
    currentCompletionProvider = null;
  }

  const fields = modelDetail?.fields ?? [];
  const m2oFields = fields.filter((f) => f.type === "many_to_one").map((f) => f.apiName);
  const o2mFields = fields.filter((f) => f.type === "one_to_many").map((f) => f.apiName);
  const numFields = fields
    .filter((f) => f.type === "number" || f.type === "decimal")
    .map((f) => f.apiName);

  const m2oChoice = m2oFields.length > 0 ? m2oFields.join(",") : "partner_id";
  const o2mChoice = o2mFields.length > 0 ? o2mFields.join(",") : "lines";
  const numChoice = numFields.length > 0 ? numFields.join(",") : "total";
  const anyFieldChoice =
    fields.length > 0 ? fields.map((f) => f.apiName).join(",") : "name,total,status";

  const disposable = m.languages.registerCompletionItemProvider("typescript", {
    triggerCharacters: [".", "("],
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range: monaco.IRange = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };
      const snippetRule = m.languages.CompletionItemInsertTextRule.InsertAsSnippet;
      const snippetKind = m.languages.CompletionItemKind.Snippet;

      const suggestions: monaco.languages.CompletionItem[] = [
        {
          label: "rel(field)",
          kind: snippetKind,
          documentation: "Resolve a many_to_one related record",
          insertText: `rel("\${1|${m2oChoice}|}")`,
          insertTextRules: snippetRule,
          range,
        },
        {
          label: "lines(field)",
          kind: snippetKind,
          documentation: "Fetch one_to_many child line records",
          insertText: `lines("\${1|${o2mChoice}|}")`,
          insertTextRules: snippetRule,
          range,
        },
        {
          label: "ui.hide/readonly/require/toast",
          kind: snippetKind,
          documentation: "Chain dynamic UI overrides and toast notification",
          insertText: `ui.hide("\${1|${anyFieldChoice}|}").readonly("\${2|${numChoice}|}").toast("\${3:Updated}", "info")`,
          insertTextRules: snippetRule,
          range,
        },
        {
          label: "calc.sum",
          kind: snippetKind,
          documentation: "Sum numeric/decimal values safely",
          insertText: `calc.sum(\${1:values})`,
          insertTextRules: snippetRule,
          range,
        },
        {
          label: "calc.pct",
          kind: snippetKind,
          documentation: "Calculate percentage with exact decimal math",
          insertText: `calc.pct(\${1:amount}, \${2:14})`,
          insertTextRules: snippetRule,
          range,
        },
        {
          label: "chatter.note",
          kind: snippetKind,
          documentation: "Post a chatter note on the current record",
          insertText: `chatter.note("\${1:Note message}")`,
          insertTextRules: snippetRule,
          range,
        },
        {
          label: "workflow.go",
          kind: snippetKind,
          documentation: "Trigger a workflow transition",
          insertText: `workflow.go("\${1:approve}")`,
          insertTextRules: snippetRule,
          range,
        },
        {
          label: "pdf.render",
          kind: snippetKind,
          documentation: "Render a PDF attachment from a print template",
          insertText: `pdf.render("\${1:default}")`,
          insertTextRules: snippetRule,
          range,
        },
        {
          label: "excel.export",
          kind: snippetKind,
          documentation: "Export model records to an Excel attachment",
          insertText: `excel.export("\${1:app.model}")`,
          insertTextRules: snippetRule,
          range,
        },
      ];

      for (const fieldName of m2oFields) {
        suggestions.push({
          label: `rel("${fieldName}")`,
          kind: m.languages.CompletionItemKind.Function,
          documentation: `Resolve many_to_one field ${fieldName}`,
          insertText: `rel("${fieldName}")`,
          range,
        });
      }

      for (const fieldName of o2mFields) {
        suggestions.push({
          label: `lines("${fieldName}")`,
          kind: m.languages.CompletionItemKind.Function,
          documentation: `Read one_to_many lines for ${fieldName}`,
          insertText: `lines("${fieldName}")`,
          range,
        });
      }

      return { suggestions };
    },
  });

  currentCompletionProvider = disposable;
  return () => {
    if (currentCompletionProvider === disposable) {
      disposable.dispose();
      currentCompletionProvider = null;
    }
  };
}
