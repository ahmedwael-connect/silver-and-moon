import {
  type FormLayout,
  type FormLayoutSection,
  type FormLayoutTab,
  type ModelWithFieldsDto,
} from "@erp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { updateModelSettings } from "@/lib/api/meta";
import { queryKeys } from "@/lib/query-keys";
import { VisualFormStudio } from "./VisualFormStudio";

export interface FormLayoutBuilderCardProps {
  model: ModelWithFieldsDto;
  disabled: boolean;
  onReloadModel: () => Promise<void>;
}

function serializeLayout(
  headerFieldIds: readonly string[],
  sections: ReadonlyArray<FormLayoutSection>,
  tabs: ReadonlyArray<FormLayoutTab>,
  fieldSpans: Readonly<Record<string, 1 | 2>>,
  hiddenFieldIds: readonly string[],
): string {
  const sortedSpans = Object.fromEntries(
    Object.entries(fieldSpans).sort(([a], [b]) => a.localeCompare(b)),
  );
  return JSON.stringify({
    headerFieldIds,
    sections,
    tabs,
    fieldSpans: sortedSpans,
    hiddenFieldIds,
  });
}

export function FormLayoutBuilderCard({
  model,
  disabled,
  onReloadModel,
}: FormLayoutBuilderCardProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const activeFields = useMemo(
    () =>
      [...model.fields]
        .filter((f) => f.status === "active")
        .sort((a, b) => a.position - b.position),
    [model.fields],
  );
  const fieldsById = useMemo(() => new Map(activeFields.map((f) => [f.id, f])), [activeFields]);

  const savedHeader = model.settings?.formLayout?.headerFieldIds ?? [];
  const savedSections = model.settings?.formLayout?.sections ?? [];
  const savedTabs = model.settings?.formLayout?.tabs ?? [];
  const savedHiddenFieldIds = useMemo<string[]>(
    () => model.settings?.formLayout?.hiddenFieldIds ?? [],
    [model.settings?.formLayout?.hiddenFieldIds],
  );
  const savedFieldSpans = useMemo<Record<string, 1 | 2>>(
    () => model.settings?.formLayout?.fieldSpans ?? {},
    [model.settings?.formLayout?.fieldSpans],
  );

  const [headerFieldIds, setHeaderFieldIds] = useState<string[]>(() => [...savedHeader]);
  const [sections, setSections] = useState<FormLayoutSection[]>(() => [...savedSections]);
  const [tabs, setTabs] = useState<FormLayoutTab[]>(() => [...savedTabs]);
  const [hiddenFieldIds, setHiddenFieldIds] = useState<string[]>(() => [...savedHiddenFieldIds]);
  const [fieldSpans, setFieldSpans] = useState<Record<string, 1 | 2>>(() => ({
    ...savedFieldSpans,
  }));

  useEffect(() => {
    const layout = model.settings?.formLayout;
    setHeaderFieldIds(layout?.headerFieldIds ?? []);
    setSections(layout?.sections ?? []);
    setTabs(layout?.tabs ?? []);
    setHiddenFieldIds(layout?.hiddenFieldIds ?? []);
    setFieldSpans(layout?.fieldSpans ? { ...layout.fieldSpans } : {});
  }, [model.id, model.revision, model.settings?.formLayout]);

  const placedIds = useMemo(() => {
    const set = new Set<string>([...headerFieldIds, ...hiddenFieldIds]);
    for (const sec of sections) {
      for (const fid of sec.fieldIds) set.add(fid);
    }
    for (const tab of tabs) {
      for (const fid of tab.fieldIds) set.add(fid);
    }
    return set;
  }, [headerFieldIds, hiddenFieldIds, sections, tabs]);

  const unplacedFields = useMemo(
    () => activeFields.filter((f) => !placedIds.has(f.id)),
    [activeFields, placedIds],
  );

  const isDirty = useMemo(
    () =>
      serializeLayout(headerFieldIds, sections, tabs, fieldSpans, hiddenFieldIds) !==
      serializeLayout(savedHeader, savedSections, savedTabs, savedFieldSpans, savedHiddenFieldIds),
    [
      headerFieldIds,
      sections,
      tabs,
      fieldSpans,
      hiddenFieldIds,
      savedHeader,
      savedSections,
      savedTabs,
      savedFieldSpans,
      savedHiddenFieldIds,
    ],
  );

  const saveMutation = useMutation({
    mutationFn: (nextLayout: FormLayout | null) =>
      updateModelSettings(model.id, {
        baseRevision: model.revision,
        displayFieldId: model.settings?.displayFieldId ?? null,
        displayTemplate: model.settings?.displayTemplate ?? null,
        defaultColumnIds: model.settings?.defaultColumnIds ?? null,
        ...(model.settings?.softDelete !== undefined
          ? { softDelete: model.settings.softDelete }
          : {}),
        formLayout: nextLayout,
      }),
    onSuccess: async () => {
      clearCatalogEtagCache();
      await queryClient.invalidateQueries({ queryKey: queryKeys.meta.model(model.id) });
      await onReloadModel();
      toast.success(t("builder.formLayout.savedToast"));
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : t("form.errors.generic"));
    },
  });

  function handleSave(): void {
    const hasSpans = Object.keys(fieldSpans).length > 0;
    const hasHidden = hiddenFieldIds.length > 0;
    const hasAny =
      headerFieldIds.length > 0 || sections.length > 0 || tabs.length > 0 || hasSpans || hasHidden;
    const payload: FormLayout | null = hasAny
      ? {
          ...(headerFieldIds.length > 0 ? { headerFieldIds } : {}),
          ...(sections.length > 0 ? { sections } : {}),
          ...(tabs.length > 0 ? { tabs } : {}),
          ...(hasSpans ? { fieldSpans } : {}),
          ...(hasHidden ? { hiddenFieldIds } : {}),
        }
      : null;
    saveMutation.mutate(payload);
  }

  function handleDiscard(): void {
    setHeaderFieldIds([...savedHeader]);
    setSections([...savedSections]);
    setTabs([...savedTabs]);
    setHiddenFieldIds([...savedHiddenFieldIds]);
    setFieldSpans({ ...savedFieldSpans });
  }

  return (
    <Card data-testid="form-layout-builder-card">
      <CardHeader className="flex flex-wrap items-start justify-between gap-2 space-y-0">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>{t("builder.formLayout.heading")}</CardTitle>
            {isDirty && (
              <Badge variant="warning" data-testid="studio-dirty-badge">
                {t("builder.formStudio.dirtyBadge")}
              </Badge>
            )}
          </div>
          <CardDescription>{t("builder.formLayout.description")}</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <VisualFormStudio
          activeFields={activeFields}
          fieldsById={fieldsById}
          unplacedFields={unplacedFields}
          headerFieldIds={headerFieldIds}
          sections={sections}
          tabs={tabs}
          fieldSpans={fieldSpans}
          hiddenFieldIds={hiddenFieldIds}
          disabled={disabled}
          onChangeHeader={setHeaderFieldIds}
          onChangeSections={setSections}
          onChangeTabs={setTabs}
          onChangeFieldSpans={setFieldSpans}
          onChangeHiddenFieldIds={setHiddenFieldIds}
        />

        {/* Live Preview Summary */}
        <div
          data-testid="form-layout-preview"
          className="rounded-md border border-dashed border-border bg-muted/20 p-3 text-xs text-muted-foreground"
        >
          {t("builder.formLayout.previewSummary", {
            header: headerFieldIds.length,
            sections: sections.length,
            tabs: tabs.length,
            unplaced: unplacedFields.length,
          })}
        </div>

        {/* Save & Dirty Action Bar */}
        <div
          data-testid="studio-save-bar"
          className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3"
        >
          <div className="flex items-center gap-2">
            {isDirty && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled || saveMutation.isPending}
                data-testid="studio-discard-btn"
                onClick={handleDiscard}
              >
                {t("builder.formStudio.discardChanges")}
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || saveMutation.isPending}
              data-testid="reset-form-layout-btn"
              onClick={() => saveMutation.mutate(null)}
            >
              {t("builder.formLayout.resetLayout")}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={disabled || saveMutation.isPending}
              data-testid="save-form-layout-btn"
              onClick={handleSave}
            >
              {saveMutation.isPending ? t("form.saving") : t("builder.formLayout.saveLayout")}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
