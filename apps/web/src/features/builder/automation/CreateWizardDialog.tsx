import { ApiNameSchema, type MetaOverviewResponseDto, type WizardDto } from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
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
import { slugifyApiName } from "@/features/builder/slugify";
import { formatOptionLabel } from "./automation-helpers";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { listScripts } from "@/lib/api/scripts";
import { createWizard } from "@/lib/api/wizards";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

export interface CreateWizardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  apps: MetaOverviewResponseDto["apps"];
  defaultAppId?: string;
  onCreated: (wizard: WizardDto) => void;
}

export function CreateWizardDialog({
  open,
  onOpenChange,
  apps,
  defaultAppId,
  onCreated,
}: CreateWizardDialogProps): ReactElement {
  const { t } = useTranslation();

  const [appId, setAppId] = useState(defaultAppId ?? apps[0]?.id ?? "");
  const [scriptId, setScriptId] = useState("");
  const [title, setTitle] = useState("");
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [description, setDescription] = useState("");
  const [submitLabel, setSubmitLabel] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const scriptsQuery = useQuery({
    queryKey: queryKeys.meta.scripts({ appId, trigger: "action" }),
    queryFn: ({ signal }) =>
      listScripts({ appId, trigger: "action", limit: 100, offset: 0 }, signal),
    enabled: open && Boolean(appId),
  });

  const actionScripts = scriptsQuery.data?.data ?? [];

  useEffect(() => {
    if (open) {
      setAppId(defaultAppId ?? apps[0]?.id ?? "");
      setScriptId("");
      setTitle("");
      setName("");
      setNameTouched(false);
      setDescription("");
      setSubmitLabel("");
      setEnabled(true);
      setErrorMessage(null);
    }
  }, [open, defaultAppId, apps]);

  useEffect(() => {
    if (open && !scriptId && actionScripts.length > 0) {
      const first = actionScripts[0];
      if (first) {
        setScriptId(first.id);
      }
    }
  }, [open, scriptId, actionScripts]);

  const handleTitleChange = (nextTitle: string): void => {
    setTitle(nextTitle);
    if (!nameTouched) {
      setName(slugifyApiName(nextTitle, "field"));
    }
  };

  const handleSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setErrorMessage(null);

    if (!appId) {
      setErrorMessage(t("builder.wizards.errors.appRequired"));
      return;
    }
    if (!title.trim()) {
      setErrorMessage(t("builder.wizards.errors.titleRequired"));
      return;
    }
    if (!ApiNameSchema.safeParse(name.trim()).success) {
      setErrorMessage(t("builder.wizards.errors.nameInvalid"));
      return;
    }
    if (!scriptId) {
      setErrorMessage(t("builder.wizards.errors.scriptRequired"));
      return;
    }

    setSubmitting(true);
    try {
      const created = await createWizard({
        appId,
        scriptId,
        name: name.trim(),
        title: title.trim(),
        description: description.trim() || null,
        submitLabel: submitLabel.trim() || null,
        fields: [],
        allowedRoles: [],
        enabled,
      });
      clearCatalogEtagCache();
      toast.success(t("builder.wizards.createdToast"));
      onCreated(created);
      onOpenChange(false);
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : t("common.unexpectedError"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" data-testid="create-wizard-dialog">
        <DialogHeader>
          <DialogTitle>{t("builder.wizards.createTitle")}</DialogTitle>
          <DialogDescription>{t("builder.wizards.createDesc")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {errorMessage && (
            <div
              role="alert"
              className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {errorMessage}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="create-wizard-app">{t("builder.wizards.fields.app")}</Label>
            <select
              id="create-wizard-app"
              data-testid="create-wizard-app-select"
              value={appId}
              onChange={(e) => {
                setAppId(e.target.value);
                setScriptId("");
              }}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">{t("builder.wizards.selectAppPlaceholder")}</option>
              {apps.map((a) => (
                <option key={a.id} value={a.id}>
                  {formatOptionLabel(a.label, a.apiName)}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="create-wizard-title">{t("builder.wizards.fields.title")}</Label>
              <Input
                id="create-wizard-title"
                data-testid="create-wizard-title-input"
                value={title}
                onChange={(e) => handleTitleChange(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="create-wizard-name">{t("builder.wizards.fields.name")}</Label>
              <Input
                id="create-wizard-name"
                dir="ltr"
                className="font-mono"
                data-testid="create-wizard-name-input"
                value={name}
                onChange={(e) => {
                  setNameTouched(true);
                  setName(e.target.value);
                }}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="create-wizard-script">{t("builder.wizards.fields.script")}</Label>
            <select
              id="create-wizard-script"
              data-testid="create-wizard-script-select"
              value={scriptId}
              onChange={(e) => setScriptId(e.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">{t("builder.wizards.selectScriptPlaceholder")}</option>
              {actionScripts.map((s) => (
                <option key={s.id} value={s.id}>
                  {formatOptionLabel(s.label, s.name)}
                </option>
              ))}
            </select>
            {actionScripts.length === 0 && !scriptsQuery.isPending && (
              <p className="text-xs text-muted-foreground">
                {t("builder.actions.noActionScripts")}
              </p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="create-wizard-submit-label">
                {t("builder.wizards.fields.submitLabel")}
              </Label>
              <Input
                id="create-wizard-submit-label"
                data-testid="create-wizard-submit-label-input"
                value={submitLabel}
                onChange={(e) => setSubmitLabel(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="create-wizard-desc">{t("builder.wizards.fields.description")}</Label>
              <Input
                id="create-wizard-desc"
                data-testid="create-wizard-desc-input"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-input"
            />
            <span>{t("builder.wizards.fields.enabled")}</span>
          </label>

          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={submitting} data-testid="create-wizard-save-btn">
              {submitting ? t("common.saving") : t("builder.wizards.createButton")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
