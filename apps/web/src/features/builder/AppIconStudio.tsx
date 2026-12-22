import {
  ALLOWED_APP_ICON_MIME_TYPES,
  type AllowedAppIconMimeType,
  type AppIconConfig,
  HEX_COLOR_PATTERN,
  MAX_APP_ICON_BYTES,
  PRESET_APP_ICONS,
  type PresetAppIcon,
  type PresetAppIconConfig,
} from "@erp/shared";
import { type ChangeEvent, type ReactElement, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AppIconBadge, PRESET_ICON_COMPONENTS } from "@/features/shell/AppIconBadge";
import { cn } from "@/lib/utils";

export interface AppIconStudioProps {
  value: AppIconConfig;
  onChange: (next: AppIconConfig) => void;
  appLabel?: string;
}

const DEFAULT_PRESET: PresetAppIconConfig = {
  kind: "preset",
  icon: "AppWindow",
  color: "#ffffff",
  bgColor: "#0f172a",
};

function isAllowedMimeType(mime: string): mime is AllowedAppIconMimeType {
  return (ALLOWED_APP_ICON_MIME_TYPES as readonly string[]).includes(mime);
}

export function AppIconStudio({ value, onChange, appLabel }: AppIconStudioProps): ReactElement {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"preset" | "upload">(value.kind);
  const [search, setSearch] = useState("");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [lastPreset, setLastPreset] = useState<{
    icon: PresetAppIcon;
    color: string;
    bgColor: string;
  }>(() =>
    value.kind === "preset"
      ? { icon: value.icon, color: value.color, bgColor: value.bgColor }
      : { icon: DEFAULT_PRESET.icon, color: DEFAULT_PRESET.color, bgColor: DEFAULT_PRESET.bgColor },
  );

  const filteredIcons = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return PRESET_APP_ICONS;
    return PRESET_APP_ICONS.filter((name) => name.toLowerCase().includes(q));
  }, [search]);

  const handleSelectTab = (nextTab: "preset" | "upload"): void => {
    setTab(nextTab);
    setUploadError(null);
    if (nextTab === "preset" && value.kind !== "preset") {
      onChange({
        kind: "preset",
        icon: lastPreset.icon,
        color: lastPreset.color,
        bgColor: lastPreset.bgColor,
        ...(value.pinned !== undefined ? { pinned: value.pinned } : {}),
      });
    }
  };

  const updatePreset = (
    patch: Partial<{ icon: PresetAppIcon; color: string; bgColor: string }>,
  ): void => {
    const next = {
      icon: patch.icon ?? (value.kind === "preset" ? value.icon : lastPreset.icon),
      color: patch.color ?? (value.kind === "preset" ? value.color : lastPreset.color),
      bgColor: patch.bgColor ?? (value.kind === "preset" ? value.bgColor : lastPreset.bgColor),
    };
    setLastPreset(next);
    onChange({
      kind: "preset",
      icon: next.icon,
      color: HEX_COLOR_PATTERN.test(next.color) ? next.color : "#ffffff",
      bgColor: HEX_COLOR_PATTERN.test(next.bgColor) ? next.bgColor : "#0f172a",
      ...(value.pinned !== undefined ? { pinned: value.pinned } : {}),
    });
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>): void => {
    setUploadError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const fileType = file.type;
    if (!isAllowedMimeType(fileType)) {
      setUploadError(t("builder.iconStudio.errors.invalidType"));
      return;
    }

    if (file.size > MAX_APP_ICON_BYTES) {
      setUploadError(t("builder.iconStudio.errors.tooLarge"));
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      const dataBase64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      if (!dataBase64) {
        setUploadError(t("builder.iconStudio.errors.readFailed"));
        return;
      }
      onChange({
        kind: "upload",
        mimeType: fileType,
        dataBase64,
        ...(value.kind === "upload" && value.bgColor ? { bgColor: value.bgColor } : {}),
        ...(value.pinned !== undefined ? { pinned: value.pinned } : {}),
      });
    };
    reader.onerror = () => {
      setUploadError(t("builder.iconStudio.errors.readFailed"));
    };
    reader.readAsDataURL(file);
  };

  const currentFg = value.kind === "preset" ? value.color : lastPreset.color;
  const currentBg = value.kind === "preset" ? value.bgColor : (value.bgColor ?? lastPreset.bgColor);

  return (
    <div
      className="space-y-3 rounded-lg border border-border bg-muted/20 p-3"
      data-testid="app-icon-studio"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <AppIconBadge iconConfig={value} size="lg" />
          <div>
            <p className="text-sm font-medium">{t("builder.iconStudio.previewLabel")}</p>
            {appLabel && <p className="text-xs text-muted-foreground">{appLabel}</p>}
          </div>
        </div>

        <div role="tablist" aria-label={t("builder.iconStudio.modeLabel")} className="flex gap-1">
          <Button
            type="button"
            role="tab"
            size="sm"
            variant={tab === "preset" ? "default" : "outline"}
            aria-selected={tab === "preset"}
            data-testid="icon-studio-tab-preset"
            onClick={() => handleSelectTab("preset")}
          >
            {t("builder.iconStudio.presetTab")}
          </Button>
          <Button
            type="button"
            role="tab"
            size="sm"
            variant={tab === "upload" ? "default" : "outline"}
            aria-selected={tab === "upload"}
            data-testid="icon-studio-tab-upload"
            onClick={() => handleSelectTab("upload")}
          >
            {t("builder.iconStudio.uploadTab")}
          </Button>
        </div>
      </div>

      {tab === "preset" ? (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="icon-studio-fg">{t("builder.iconStudio.fgColor")}</Label>
              <div className="flex items-center gap-2">
                <input
                  id="icon-studio-fg"
                  type="color"
                  aria-label={t("builder.iconStudio.fgColor")}
                  data-testid="icon-studio-fg-color"
                  value={currentFg}
                  onChange={(e) => updatePreset({ color: e.target.value })}
                  className="h-9 w-11 cursor-pointer rounded border border-border bg-background p-0.5"
                />
                <span className="font-mono text-xs text-muted-foreground">{currentFg}</span>
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="icon-studio-bg">{t("builder.iconStudio.bgColor")}</Label>
              <div className="flex items-center gap-2">
                <input
                  id="icon-studio-bg"
                  type="color"
                  aria-label={t("builder.iconStudio.bgColor")}
                  data-testid="icon-studio-bg-color"
                  value={currentBg}
                  onChange={(e) => updatePreset({ bgColor: e.target.value })}
                  className="h-9 w-11 cursor-pointer rounded border border-border bg-background p-0.5"
                />
                <span className="font-mono text-xs text-muted-foreground">{currentBg}</span>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="icon-studio-search">{t("builder.iconStudio.searchLabel")}</Label>
            <Input
              id="icon-studio-search"
              data-testid="icon-studio-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("builder.iconStudio.searchPlaceholder")}
            />
          </div>

          <div
            role="region"
            tabIndex={0}
            aria-label={t("builder.iconStudio.gridLabel")}
            className="grid max-h-40 grid-cols-7 gap-1.5 overflow-y-auto rounded-md border border-border bg-background p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:grid-cols-9"
          >
            {filteredIcons.map((iconName) => {
              const IconComp = PRESET_ICON_COMPONENTS[iconName];
              const isSelected = value.kind === "preset" && value.icon === iconName;
              return (
                <button
                  key={iconName}
                  type="button"
                  aria-label={iconName}
                  aria-pressed={isSelected}
                  data-testid={`icon-studio-option-${iconName}`}
                  onClick={() => updatePreset({ icon: iconName })}
                  className={cn(
                    "flex h-9 w-9 items-center justify-center rounded-md border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isSelected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-transparent text-foreground hover:bg-accent",
                  )}
                >
                  <IconComp className="h-4 w-4" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <Label htmlFor="icon-studio-file">{t("builder.iconStudio.uploadLabel")}</Label>
          <Input
            id="icon-studio-file"
            type="file"
            accept="image/png,image/webp,image/jpeg"
            data-testid="icon-studio-file-input"
            onChange={handleFileChange}
          />
          <p className="text-xs text-muted-foreground">{t("builder.iconStudio.uploadHelp")}</p>
          {uploadError && (
            <p
              role="alert"
              data-testid="icon-studio-upload-error"
              className="text-xs text-destructive"
            >
              {uploadError}
            </p>
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
        <div className="min-w-0">
          <Label htmlFor="icon-studio-pinned" className="text-sm font-medium">
            {t("builder.iconStudio.pinnedLabel")}
          </Label>
          <p className="text-xs text-muted-foreground">{t("builder.iconStudio.pinnedHelp")}</p>
        </div>
        <input
          id="icon-studio-pinned"
          type="checkbox"
          data-testid="icon-studio-pinned-toggle"
          checked={value.pinned === true}
          onChange={(e) => {
            onChange({
              ...value,
              pinned: e.target.checked,
            });
          }}
          className="h-4 w-4 shrink-0 cursor-pointer rounded border-border accent-primary"
        />
      </div>
    </div>
  );
}
