import { DiffEditor, type DiffOnMount } from "@monaco-editor/react";
import { type ReactElement, useEffect, useRef } from "react";
import { useIsDarkTheme } from "@/lib/theme";
import { ensureMonacoSetup } from "./monaco-setup";

ensureMonacoSetup();

export interface MonacoDiffViewerProps {
  original: string;
  modified: string;
  height?: string;
}

export default function MonacoDiffViewer({
  original,
  modified,
  height = "340px",
}: MonacoDiffViewerProps): ReactElement {
  const isDark = useIsDarkTheme();
  const diffEditorRef = useRef<Parameters<DiffOnMount>[0] | null>(null);

  const handleMount: DiffOnMount = (editor) => {
    diffEditorRef.current = editor;
  };

  useEffect(() => {
    return () => {
      const editor = diffEditorRef.current;
      diffEditorRef.current = null;
      if (editor) {
        try {
          editor.setModel(null);
        } catch {
          // Guard against Monaco disposing the model before the DiffEditor widget resets.
        }
      }
    };
  }, []);

  return (
    <div
      dir="ltr"
      data-testid="monaco-diff-container"
      className="overflow-hidden rounded-md border border-border bg-background"
    >
      <DiffEditor
        height={height}
        language="typescript"
        theme={isDark ? "vs-dark" : "vs"}
        original={original}
        modified={modified}
        keepCurrentOriginalModel
        keepCurrentModifiedModel
        onMount={handleMount}
        options={{
          readOnly: true,
          renderSideBySide: true,
          minimap: { enabled: false },
          fontSize: 13,
          scrollBeyondLastLine: false,
          automaticLayout: true,
        }}
      />
    </div>
  );
}
