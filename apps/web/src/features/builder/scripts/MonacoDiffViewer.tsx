import { DiffEditor } from "@monaco-editor/react";
import type { ReactElement } from "react";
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
  return (
    <div
      dir="ltr"
      data-testid="monaco-diff-container"
      className="overflow-hidden rounded-md border border-border bg-background"
    >
      <DiffEditor
        height={height}
        language="typescript"
        original={original}
        modified={modified}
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
