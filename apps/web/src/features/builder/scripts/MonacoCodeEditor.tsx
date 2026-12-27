import type { ModelWithFieldsDto } from "@erp/shared";
import Editor, { type OnMount } from "@monaco-editor/react";
import { type ReactElement, useEffect, useRef } from "react";
import { useIsDarkTheme } from "@/lib/theme";
import {
  ensureMonacoSetup,
  registerLunarScriptCompletions,
  setScriptCatalogExtraLib,
} from "./monaco-setup";

const monacoInstance = ensureMonacoSetup();

export interface MonacoEditorHandle {
  insertTextAtCursor: (text: string) => void;
}

export interface MonacoCodeEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  language?: string;
  dts?: string;
  modelDetail?: ModelWithFieldsDto | undefined;
  height?: string;
  readOnly?: boolean;
  onSaveShortcut?: () => void;
  onEditorReady?: (handle: MonacoEditorHandle) => void;
}

export default function MonacoCodeEditor({
  value,
  onChange,
  language = "typescript",
  dts,
  modelDetail,
  height = "420px",
  readOnly = false,
  onSaveShortcut,
  onEditorReady,
}: MonacoCodeEditorProps): ReactElement {
  const isDark = useIsDarkTheme();
  const onSaveRef = useRef(onSaveShortcut);
  onSaveRef.current = onSaveShortcut;
  const onEditorReadyRef = useRef(onEditorReady);
  onEditorReadyRef.current = onEditorReady;

  useEffect(() => {
    if (!dts) return undefined;
    return setScriptCatalogExtraLib(dts);
  }, [dts]);

  useEffect(() => {
    return registerLunarScriptCompletions(modelDetail);
  }, [modelDetail]);

  const handleMount: OnMount = (editor) => {
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.KeyS, () => {
      onSaveRef.current?.();
    });
    onEditorReadyRef.current?.({
      insertTextAtCursor(text: string): void {
        const selection = editor.getSelection();
        if (selection) {
          editor.executeEdits("recipe-palette", [
            {
              range: selection,
              text,
              forceMoveMarkers: true,
            },
          ]);
          editor.focus();
          return;
        }
        const model = editor.getModel();
        if (model) {
          const lineCount = model.getLineCount();
          const lastCol = model.getLineMaxColumn(lineCount);
          editor.executeEdits("recipe-palette", [
            {
              range: new monacoInstance.Range(lineCount, lastCol, lineCount, lastCol),
              text: `\n${text}`,
              forceMoveMarkers: true,
            },
          ]);
          editor.focus();
        }
      },
    });
  };

  return (
    <div
      dir="ltr"
      data-testid="monaco-editor-container"
      className="overflow-hidden rounded-md border border-border bg-background"
    >
      <Editor
        height={height}
        language={language}
        defaultLanguage={language}
        theme={isDark ? "vs-dark" : "vs"}
        value={value}
        onChange={(next) => onChange(next ?? "")}
        onMount={handleMount}
        options={{
          minimap: { enabled: false },
          fontSize: 13,
          lineNumbers: "on",
          tabSize: 2,
          scrollBeyondLastLine: false,
          automaticLayout: true,
          readOnly,
        }}
      />
    </div>
  );
}
