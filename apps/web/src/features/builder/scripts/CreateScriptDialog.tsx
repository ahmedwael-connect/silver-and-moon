import {
  ApiNameSchema,
  type MetaOverviewResponseDto,
  SCRIPT_TRIGGERS,
  type ScriptDto,
  type ScriptTrigger,
} from "@erp/shared";
import { type FormEvent, type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createScript } from "@/lib/api/scripts";
import { ApiError } from "@/lib/errors";
import { parseWatchFieldsInput, SCRIPT_STARTER_TEMPLATES } from "./script-editor-helpers";

export interface CreateScriptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  apps: MetaOverviewResponseDto["apps"];
  defaultAppId?: string;
  defaultModelId?: string;
  onCreated: (script: ScriptDto) => void;
}

function toApiNameSlug(label: string): string {
  return label
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^[^a-z]+/, "")
    .replace(/_+$/, "")
    .slice(0, 40);
}

function formatOptionLabel(label: string, apiName: string): string {
  return `${label} (${apiName})`;
}

export function CreateScriptDialog({
  open,
  onOpenChange,
  apps,
  defaultAppId,
  defaultModelId,
  onCreated,
}: CreateScriptDialogProps): ReactElement {
  const { t } = useTranslation();

  const initialAppId = defaultAppId ?? apps[0]?.id ?? "";
  const [appId, setAppId] = useState(initialAppId);
  const [modelId, setModelId] = useState(defaultModelId ?? "");
  const [label, setLabel] = useState("");
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [trigger, setTrigger] = useState<ScriptTrigger>("before_create");
  const [watchFieldsRaw, setWatchFieldsRaw] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setAppId(defaultAppId ?? apps[0]?.id ?? "");
      setModelId(defaultModelId ?? "");
      setLabel("");
      setName("");
      setNameTouched(false);
      setTrigger("before_create");
      setWatchFieldsRaw("");
      setEnabled(true);
      setErrorMessage(null);
    }
  }, [open, defaultAppId, defaultModelId, apps]);

  const modelsForApp = useMemo(() => {
    const selectedApp = apps.find((a) => a.id === appId);
    return selectedApp?.models ?? [];
  }, [apps, appId]);

  const handleLabelChange = (nextLabel: string): void => {
    setLabel(nextLabel);
    if (!nameTouched) {
      setName(toApiNameSlug(nextLabel));
    }
  };

  const handleSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setErrorMessage(null);

    if (!appId) {
      setErrorMessage(t("builder.scripts.create.appRequired"));
      return;
    }
    if (!label.trim()) {
      setErrorMessage(t("builder.scripts.create.labelRequired"));
      return;
    }
    if (!ApiNameSchema.safeParse(name.trim()).success) {
      setErrorMessage(t("builder.scripts.create.invalidApiName"));
      return;
    }

    let watchFields: string[] | null | undefined;
    if (trigger === "field_change") {
      const parsedWatch = parseWatchFieldsInput(watchFieldsRaw);
      if (!parsedWatch.ok) {
        setErrorMessage(
          t("builder.scripts.create.invalidWatchField", { field: parsedWatch.invalidField }),
        );
        return;
      }
      watchFields = parsedWatch.value;
    }

    setSubmitting(true);
    try {
      const created = await createScript({
        appId,
        modelId: modelId ? modelId : null,
        name: name.trim(),
        label: label.trim(),
        trigger,
        ...(watchFields !== undefined ? { watchFields } : {}),
        sourceTs: SCRIPT_STARTER_TEMPLATES[trigger],
        enabled,
      });
      onOpenChange(false);
      onCreated(created);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(t(`errors.${err.code}`, { defaultValue: err.message }));
      } else {
        setErrorMessage(t("errors.UNKNOWN"));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("builder.scripts.create.title")}</DialogTitle>
          <DialogDescription>{t("builder.scripts.create.description")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {errorMessage && (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {errorMessage}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="create-script-app">{t("builder.scripts.fields.app")}</Label>
              <select
                id="create-script-app"
                value={appId}
                onChange={(e) => {
                  setAppId(e.target.value);
                  setModelId("");
                }}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                {apps.map((a) => (
                  <option key={a.id} value={a.id}>
                    {formatOptionLabel(a.label, a.apiName)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="create-script-model">{t("builder.scripts.fields.model")}</Label>
              <select
                id="create-script-model"
                value={modelId}
                onChange={(e) => setModelId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="">{t("builder.scripts.noModel")}</option>
                {modelsForApp.map((m) => (
                  <option key={m.id} value={m.id}>
                    {formatOptionLabel(m.label, m.apiName)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="create-script-label">{t("builder.scripts.fields.label")}</Label>
              <Input
                id="create-script-label"
                value={label}
                onChange={(e) => handleLabelChange(e.target.value)}
                placeholder={t("builder.scripts.create.labelPlaceholder")}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="create-script-name">{t("builder.scripts.fields.name")}</Label>
              <Input
                id="create-script-name"
                dir="ltr"
                value={name}
                onChange={(e) => {
                  setNameTouched(true);
                  setName(e.target.value);
                }}
                placeholder={t("builder.scripts.create.namePlaceholder")}
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="create-script-trigger">{t("builder.scripts.fields.trigger")}</Label>
            <select
              id="create-script-trigger"
              value={trigger}
              onChange={(e) => setTrigger(e.target.value as ScriptTrigger)}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              {SCRIPT_TRIGGERS.map((tr) => (
                <option key={tr} value={tr}>
                  {t(`builder.scripts.triggers.${tr}`)}
                </option>
              ))}
            </select>
          </div>

          {trigger === "field_change" && (
            <div className="space-y-1.5">
              <Label htmlFor="create-script-watch-fields">
                {t("builder.scripts.fields.watchFields")}
              </Label>
              <Input
                id="create-script-watch-fields"
                dir="ltr"
                value={watchFieldsRaw}
                onChange={(e) => setWatchFieldsRaw(e.target.value)}
                placeholder={t("builder.scripts.watchFieldsPlaceholder")}
              />
            </div>
          )}

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-input"
            />
            <span>{t("builder.scripts.fields.enabled")}</span>
          </label>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? t("common.saving") : t("builder.scripts.create.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
