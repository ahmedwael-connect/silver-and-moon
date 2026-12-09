import {
  SETTING_FIELD_TYPES,
  type SettingDefinitionDto,
  type SettingFieldType,
  type SettingOption,
} from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Settings, Trash2 } from "lucide-react";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createSettingDefinition,
  deleteSettingDefinition,
  fetchSettingDefinitions,
} from "@/lib/api/app-settings";

export interface SettingsSchemaCardProps {
  appId: string;
  modelId?: string;
}

export function SettingsSchemaCard({ appId, modelId }: SettingsSchemaCardProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [key, setKey] = useState("");
  const [label, setLabel] = useState("");
  const [labelAr, setLabelAr] = useState("");
  const [description, setDescription] = useState("");
  const [fieldType, setFieldType] = useState<SettingFieldType>("text");
  const [optionsCsv, setOptionsCsv] = useState("");
  const [defaultRaw, setDefaultRaw] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const defsQuery = useQuery({
    queryKey: ["builder", "setting-definitions", appId, modelId ?? "app"],
    queryFn: ({ signal }) => fetchSettingDefinitions(appId, modelId, signal),
  });

  const createMutation = useMutation({
    mutationFn: () => {
      const options: SettingOption[] =
        fieldType === "select"
          ? optionsCsv
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
              .map((v) => ({ value: v, label: v }))
          : [];

      let defaultValue: unknown = null;
      if (defaultRaw.trim() !== "") {
        if (fieldType === "boolean") {
          defaultValue = defaultRaw.trim().toLowerCase() === "true";
        } else if (fieldType === "number") {
          defaultValue = Number(defaultRaw.trim());
        } else if (fieldType === "json") {
          defaultValue = JSON.parse(defaultRaw.trim()) as unknown;
        } else {
          defaultValue = defaultRaw.trim();
        }
      }

      return createSettingDefinition(appId, {
        modelId: modelId ?? null,
        key: key.trim(),
        label: label.trim(),
        labelAr: labelAr.trim() || null,
        description: description.trim() || null,
        fieldType,
        options,
        defaultValue,
        sequence: (defsQuery.data ?? []).length,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["builder", "setting-definitions", appId, modelId ?? "app"],
      });
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      setKey("");
      setLabel("");
      setLabelAr("");
      setDescription("");
      setOptionsCsv("");
      setDefaultRaw("");
      setFormError(null);
      toast.success(t("builderSettings.createdToast"));
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : t("common.error");
      setFormError(msg);
      toast.error(msg);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteSettingDefinition(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["builder", "setting-definitions", appId, modelId ?? "app"],
      });
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      toast.success(t("builderSettings.deletedToast"));
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : t("common.error"));
    },
  });

  const definitions: SettingDefinitionDto[] = (defsQuery.data ?? []).filter((d) =>
    modelId ? d.modelId === modelId : d.modelId === null,
  );

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!key.trim() || !label.trim()) {
      setFormError(t("builderSettings.keyAndLabelRequired"));
      return;
    }
    if (fieldType === "json" && defaultRaw.trim() !== "") {
      try {
        JSON.parse(defaultRaw.trim());
      } catch {
        setFormError(t("builderSettings.invalidDefaultJson"));
        return;
      }
    }
    createMutation.mutate();
  };

  return (
    <Card data-testid={modelId ? "model-settings-schema-card" : "app-settings-schema-card"}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Settings className="h-5 w-5 text-primary" aria-hidden="true" />
          <span>{modelId ? t("builderSettings.modelTitle") : t("builderSettings.appTitle")}</span>
        </CardTitle>
        <CardDescription>{t("builderSettings.description")}</CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {formError && (
          <p
            role="alert"
            className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {formError}
          </p>
        )}

        <form
          onSubmit={handleSubmit}
          className="grid gap-3 rounded-lg border border-border bg-muted/30 p-3 sm:grid-cols-2 lg:grid-cols-3"
        >
          <div className="space-y-1">
            <Label htmlFor={`setting-key-${modelId ?? "app"}`}>
              {t("builderSettings.keyLabel")}
            </Label>
            <Input
              id={`setting-key-${modelId ?? "app"}`}
              data-testid="builder-setting-key-input"
              className="font-mono"
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor={`setting-label-${modelId ?? "app"}`}>
              {t("builderSettings.labelEn")}
            </Label>
            <Input
              id={`setting-label-${modelId ?? "app"}`}
              data-testid="builder-setting-label-input"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor={`setting-label-ar-${modelId ?? "app"}`}>
              {t("builderSettings.labelAr")}
            </Label>
            <Input
              id={`setting-label-ar-${modelId ?? "app"}`}
              value={labelAr}
              onChange={(e) => setLabelAr(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor={`setting-type-${modelId ?? "app"}`}>
              {t("builderSettings.typeLabel")}
            </Label>
            <select
              id={`setting-type-${modelId ?? "app"}`}
              data-testid="builder-setting-type-select"
              value={fieldType}
              onChange={(e) => setFieldType(e.target.value as SettingFieldType)}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {SETTING_FIELD_TYPES.map((ft) => (
                <option key={ft} value={ft}>
                  {t(`builderSettings.type.${ft}`)}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <Label htmlFor={`setting-default-${modelId ?? "app"}`}>
              {t("builderSettings.defaultLabel")}
            </Label>
            <Input
              id={`setting-default-${modelId ?? "app"}`}
              data-testid="builder-setting-default-input"
              value={defaultRaw}
              onChange={(e) => setDefaultRaw(e.target.value)}
            />
          </div>

          {fieldType === "select" && (
            <div className="space-y-1">
              <Label htmlFor={`setting-options-${modelId ?? "app"}`}>
                {t("builderSettings.optionsLabel")}
              </Label>
              <Input
                id={`setting-options-${modelId ?? "app"}`}
                data-testid="builder-setting-options-input"
                value={optionsCsv}
                onChange={(e) => setOptionsCsv(e.target.value)}
              />
            </div>
          )}

          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor={`setting-desc-${modelId ?? "app"}`}>
              {t("builderSettings.descriptionLabel")}
            </Label>
            <Input
              id={`setting-desc-${modelId ?? "app"}`}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="flex items-end">
            <Button
              type="submit"
              variant="secondary"
              data-testid="builder-setting-add-btn"
              disabled={createMutation.isPending}
            >
              <Plus className="me-1.5 h-4 w-4" aria-hidden="true" />
              <span>{t("builderSettings.addSetting")}</span>
            </Button>
          </div>
        </form>

        {definitions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("builderSettings.emptyState")}</p>
        ) : (
          <ul className="space-y-2" data-testid="builder-settings-list">
            {definitions.map((d) => (
              <li
                key={d.id}
                className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="text-sm font-medium">{d.label}</span>
                  <Badge variant="outline" className="font-mono text-xs">
                    {d.key}
                  </Badge>
                  <Badge variant="secondary" className="text-xs">
                    {d.fieldType}
                  </Badge>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("common.delete")}
                  disabled={deleteMutation.isPending}
                  onClick={() => deleteMutation.mutate(d.id)}
                >
                  <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
