import Editor, { type OnMount } from "@monaco-editor/react";
import { type ReactElement, useEffect, useRef } from "react";
import { ensureMonacoSetup, setScriptCatalogExtraLib } from "./monaco-setup";

const monacoInstance = ensureMonacoSetup();

export interface MonacoCodeEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  dts?: string;
  height?: string;
  readOnly?: boolean;
  onSaveShortcut?: () => void;
}

export default function MonacoCodeEditor({
  value,
  onChange,
  dts,
  height = "420px",
  readOnly = false,
  onSaveShortcut,
}: MonacoCodeEditorProps): ReactElement {
  const onSaveRef = useRef(onSaveShortcut);
  onSaveRef.current = onSaveShortcut;

  useEffect(() => {
    if (!dts) return undefined;
    return setScriptCatalogExtraLib(dts);
  }, [dts]);

  const handleMount: OnMount = (editor) => {
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.KeyS, () => {
      onSaveRef.current?.();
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
        defaultLanguage="typescript"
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
