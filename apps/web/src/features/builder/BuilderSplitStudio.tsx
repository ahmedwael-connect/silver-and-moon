import { Eye, EyeOff, GripVertical } from "lucide-react";
import {
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

export const BUILDER_SPLIT_STORAGE_KEY = "erp:builderSplitRatio";
export const BUILDER_SPLIT_MIN = 40;
export const BUILDER_SPLIT_MAX = 75;
export const BUILDER_SPLIT_DEFAULT = 58;

export function clampSplitRatio(value: number): number {
  if (!Number.isFinite(value)) {
    return BUILDER_SPLIT_DEFAULT;
  }
  const asPercent = value > 0 && value <= 1 ? value * 100 : value;
  return Math.min(BUILDER_SPLIT_MAX, Math.max(BUILDER_SPLIT_MIN, Math.round(asPercent * 10) / 10));
}

function readStoredSplitRatio(): number {
  try {
    const raw = window.localStorage.getItem(BUILDER_SPLIT_STORAGE_KEY);
    if (!raw) return BUILDER_SPLIT_DEFAULT;
    const parsed = Number.parseFloat(raw);
    if (!Number.isFinite(parsed)) return BUILDER_SPLIT_DEFAULT;
    return clampSplitRatio(parsed);
  } catch {
    return BUILDER_SPLIT_DEFAULT;
  }
}

function persistSplitRatio(ratio: number): void {
  try {
    window.localStorage.setItem(BUILDER_SPLIT_STORAGE_KEY, String(ratio));
  } catch {
    // Ignore storage quota or privacy errors
  }
}

export interface BuilderSplitStudioProps {
  editor: ReactNode;
  preview: ReactNode;
  defaultPreviewOpen?: boolean;
  headerActions?: ReactNode;
}

export function BuilderSplitStudio({
  editor,
  preview,
  defaultPreviewOpen = true,
  headerActions,
}: BuilderSplitStudioProps): ReactElement {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [ratio, setRatio] = useState<number>(() => readStoredSplitRatio());
  const [previewOpen, setPreviewOpen] = useState<boolean>(defaultPreviewOpen);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const updateRatio = useCallback((next: number): void => {
    const clamped = clampSplitRatio(next);
    setRatio(clamped);
    persistSplitRatio(clamped);
  }, []);

  useEffect(() => {
    if (!isDragging) return;

    const handlePointerMove = (e: PointerEvent): void => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;

      const isRtl =
        typeof document !== "undefined" &&
        (document.documentElement.dir === "rtl" || getComputedStyle(container).direction === "rtl");

      const offsetX = isRtl ? rect.right - e.clientX : e.clientX - rect.left;
      const pct = (offsetX / rect.width) * 100;
      updateRatio(pct);
    };

    const handlePointerUp = (): void => {
      setIsDragging(false);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [isDragging, updateRatio]);

  const handleDividerPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDividerKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const isRtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
      const delta = e.key === "ArrowRight" ? (isRtl ? -2 : 2) : isRtl ? 2 : -2;
      updateRatio(ratio + delta);
    } else if (e.key === "Home") {
      e.preventDefault();
      updateRatio(BUILDER_SPLIT_MIN);
    } else if (e.key === "End") {
      e.preventDefault();
      updateRatio(BUILDER_SPLIT_MAX);
    }
  };

  return (
    <div className="space-y-3" data-testid="builder-split-studio">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2">
        <div className="text-xs font-medium text-muted-foreground">
          {t("builder.splitStudio.toolbarLabel")}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {headerActions}
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="toggle-preview-pane-btn"
            aria-pressed={previewOpen}
            onClick={() => setPreviewOpen((prev) => !prev)}
          >
            {previewOpen ? (
              <>
                <EyeOff className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("builder.splitStudio.hidePreview")}</span>
              </>
            ) : (
              <>
                <Eye className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("builder.splitStudio.showPreview")}</span>
              </>
            )}
          </Button>
        </div>
      </div>

      <div
        ref={containerRef}
        className={`flex flex-col gap-4 ${previewOpen ? "lg:flex-row lg:items-start lg:gap-0" : ""}`}
      >
        <div
          data-testid="split-studio-editor-pane"
          style={previewOpen ? { flexBasis: `${ratio}%` } : undefined}
          className={`min-w-0 space-y-6 ${previewOpen ? "lg:shrink-0 lg:grow-0 lg:pe-3" : "w-full"}`}
        >
          {editor}
        </div>

        {previewOpen && (
          <>
            <div
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label={t("builder.splitStudio.resizeHandleAria")}
              aria-valuemin={BUILDER_SPLIT_MIN}
              aria-valuemax={BUILDER_SPLIT_MAX}
              aria-valuenow={Math.round(ratio)}
              data-testid="split-studio-divider"
              onPointerDown={handleDividerPointerDown}
              onKeyDown={handleDividerKeyDown}
              className={`hidden shrink-0 cursor-col-resize select-none items-center justify-center self-stretch px-1 lg:flex ${
                isDragging ? "text-primary" : "text-muted-foreground/60 hover:text-primary"
              }`}
            >
              <div
                className={`flex h-full w-1 items-center justify-center rounded-full transition-colors ${
                  isDragging ? "bg-primary/50" : "bg-border hover:bg-primary/40"
                }`}
              >
                <GripVertical className="h-4 w-4 shrink-0" aria-hidden="true" />
              </div>
            </div>

            <aside
              data-testid="split-studio-preview-pane"
              style={{ flexBasis: `${100 - ratio}%` }}
              className="min-w-0 flex-1 lg:sticky lg:top-4 lg:ps-3"
              aria-label={t("builder.splitStudio.previewPaneAria")}
            >
              {preview}
            </aside>
          </>
        )}
      </div>
    </div>
  );
}
